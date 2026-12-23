// lib/payouts.ts — vendor balances and weekly payouts (Spec 1 "Fees and
// vendor payouts"), and the daily reconciliation against WiPay.
//
//   vendorBalance    Held (sales younger than payouts.holdDays) and Available
//   buildPayoutBatch every Monday: each vendor with at least J$2,000 Available
//                    and bank details on file gets a PENDING payout
//   markPayoutPaid   an ETA admin sent the transfer: the payout line takes the
//                    balance down and the statement is written
//   reconcileDay     ETA's top-ups and card refunds for a day against WiPay's
//                    report, to the cent; a mismatch alerts the admins
import { prisma } from '@/lib/prisma'
import { settings } from '@/lib/settings'
import { ACC, post } from '@/lib/ledger'
import { convert } from '@/lib/money'
import { getUsdToJmd } from '@/lib/exchange-rate'
import { addJmDays, jmAt, jmDay, jmDayEnd, jmDayStart, jmParts } from '@/lib/jm-time'
import { wipay } from '@/lib/wipay'
import { emailConfigured, send } from '@/lib/email'
import { notifyUser } from '@/lib/notify'

export class PayoutError extends Error {
  constructor(message: string, public code: string, public status = 400) { super(message) }
}

export async function vendorBalance(vendorId: string, at = new Date()) {
  const account = ACC.vendor(vendorId)
  const [all, held] = await Promise.all([
    prisma.moneyLine.aggregate({ where: { account }, _sum: { cents: true } }),
    prisma.moneyLine.aggregate({ where: { account, availableAt: { gt: at } }, _sum: { cents: true } }),
  ])
  const totalCents = all._sum.cents ?? 0
  const heldCents = held._sum.cents ?? 0
  return { totalCents, heldCents, availableCents: totalCents - heldCents }
}

/** Bank details are on file and not in the hold after a change (Spec 6). */
function canBePaid(v: { bankAccountRef: string | null; payoutHoldUntil: Date | null; state: string }, at: Date) {
  return Boolean(v.bankAccountRef) && (!v.payoutHoldUntil || v.payoutHoldUntil <= at) && v.state !== 'PAUSED' && v.state !== 'REMOVED'
}

/**
 * The Monday batch (payouts.payoutWeekday). One PENDING payout per vendor per
 * batch day, for what's Available beyond any payout still waiting to be marked
 * paid. A vendor without bank details is skipped: their balance waits.
 */
export async function buildPayoutBatch(at = new Date(), opts: { anyDay?: boolean } = {}) {
  const p = await settings('payouts')
  const parts = jmParts(at)
  if (!opts.anyDay && parts.weekday !== p.payoutWeekday) return { day: jmDay(at), payouts: [] as Array<{ vendorId: string; cents: number }>, skipped: 'not payout day' }
  const day = jmDay(at)
  const rate = await getUsdToJmd()
  const minimumUsdCents = convert(p.minimumJmdCents, 'JMD', 'USD', rate.rateMicro)
  const accounts = await prisma.moneyLine.groupBy({ by: ['account'], where: { account: { startsWith: 'vendor:' } }, _sum: { cents: true } })
  const out: Array<{ vendorId: string; cents: number }> = []
  for (const a of accounts) {
    if ((a._sum.cents ?? 0) <= 0) continue
    const vendorId = a.account.slice('vendor:'.length)
    const v = await prisma.vendor.findUnique({ where: { id: vendorId }, select: { bankAccountRef: true, payoutHoldUntil: true, state: true } })
    if (!v || !canBePaid(v, at)) continue
    const bal = await vendorBalance(vendorId, at)
    const waiting = await prisma.payout.aggregate({ where: { vendorId, status: 'PENDING' }, _sum: { cents: true } })
    const cents = bal.availableCents - (waiting._sum.cents ?? 0)
    if (cents < minimumUsdCents) continue
    try {
      await prisma.payout.create({ data: { vendorId, batchDay: day, cents } })
      out.push({ vendorId, cents })
    } catch (e) {
      if ((e as { code?: string }).code !== 'P2002') throw e
    }
  }
  return { day, payouts: out, minimumUsdCents }
}

/** What a payout covers: the vendor's lines since their last paid payout. */
async function statementFor(vendorId: string, payout: { id: string; cents: number; reference: string | null; batchDay: string }, since: Date | null, until: Date) {
  const lines = await prisma.moneyLine.findMany({ where: { account: ACC.vendor(vendorId), createdAt: { ...(since ? { gt: since } : {}), lte: until }, payoutId: null } })
  const sum = (kinds: string[]) => lines.filter(l => kinds.includes(l.kind)).reduce((s, l) => s + l.cents, 0)
  const txIds = Array.from(new Set(lines.map(l => l.transactionId).filter((x): x is string => Boolean(x))))
  const fees = txIds.length ? await prisma.moneyLine.aggregate({ where: { account: ACC.fees, kind: 'fee', transactionId: { in: txIds } }, _sum: { cents: true } }) : { _sum: { cents: 0 } }
  const shares = sum(['share'])
  const feeCents = fees._sum.cents ?? 0
  return {
    vendorId,
    batchDay: payout.batchDay,
    from: since?.toISOString() ?? null,
    to: until.toISOString(),
    salesCents: shares + feeCents, // gross sales before ETA's fee
    tipsCents: sum(['tip']),
    feesCents: feeCents,
    refundsCents: -(sum(['refund_share', 'refund_tip'])),
    payoutCents: payout.cents,
    reference: payout.reference,
  }
}

/** An ETA admin sent the bank transfer: marks it paid with its reference, takes it off the balance, writes the statement. */
export async function markPayoutPaid(payoutId: string, reference: string, adminId: string, at = new Date()) {
  const p = await prisma.payout.findUnique({ where: { id: payoutId } })
  if (!p) throw new PayoutError('Payout not found', 'NOT_FOUND', 404)
  if (p.status === 'PAID') return p
  const prev = await prisma.payout.findFirst({ where: { vendorId: p.vendorId, status: 'PAID' }, orderBy: { paidAt: 'desc' } })
  const statement = await statementFor(p.vendorId, { ...p, reference }, prev?.paidAt ?? null, at)
  const done = await prisma.$transaction(async tx => {
    const claimed = await tx.payout.updateMany({ where: { id: p.id, status: 'PENDING' }, data: { status: 'PAID', reference, paidAt: at, paidById: adminId, statement } })
    if (!claimed.count) return false
    await post(tx, [
      { account: ACC.vendor(p.vendorId), cents: -p.cents, kind: 'payout', payoutId: p.id },
      { account: ACC.payouts, cents: p.cents, kind: 'payout', payoutId: p.id },
    ])
    return true
  })
  if (done) {
    const owners = await prisma.businessMember.findMany({ where: { vendorId: p.vendorId, role: 'OWNER', removedAt: null }, select: { userId: true } })
    await Promise.all(owners.map(o => notifyUser(o.userId, 'bookings', `payout:${p.id}:${o.userId}`, { title: 'Payout sent', body: `Your weekly payout is on its way (ref ${reference}). Your statement is in the business app.`, url: `/biz/${p.vendorId}` })))
  }
  return prisma.payout.findUniqueOrThrow({ where: { id: p.id } })
}

/** ETA's own totals for a Jamaica day: confirmed top-ups and card refunds sent. */
export async function ourDailyTotals(day: string) {
  const from = jmDayStart(day)
  const to = jmDayEnd(day)
  const [tops, refunds] = await Promise.all([
    prisma.topUp.aggregate({ where: { status: 'CONFIRMED', confirmedAt: { gte: from, lte: to }, wipayRef: { not: null } }, _sum: { confirmedCents: true, feeCents: true } }),
    prisma.cardRefund.aggregate({ where: { status: 'SENT', sentAt: { gte: from, lte: to } }, _sum: { cents: true } }),
  ])
  return { topUpCents: tops._sum.confirmedCents ?? 0, refundCents: refunds._sum.cents ?? 0 }
}

/** The daily reconciliation: ETA's records against WiPay's report, to the cent. A mismatch alerts the admins. */
export async function reconcileDay(day: string) {
  const ours = await ourDailyTotals(day)
  let theirs: { topUpCents: number; refundCents: number } | null = null
  let error: string | null = null
  try { theirs = await wipay().dailyReport(day) } catch (e) { error = e instanceof Error ? e.message : 'WiPay report failed' }
  const ok = Boolean(theirs && theirs.topUpCents === ours.topUpCents && theirs.refundCents === ours.refundCents)
  const ourCents = ours.topUpCents - ours.refundCents
  const wipayCents = theirs ? theirs.topUpCents - theirs.refundCents : 0
  const detail = { ours, theirs, error }
  const row = await prisma.reconciliation.upsert({ where: { day }, create: { day, ourCents, wipayCents, ok, detail }, update: { ourCents, wipayCents, ok, detail } })
  if (!ok) await alertAdmins(`ETA reconciliation ${day}: records don’t match WiPay`, `ETA: top-ups ${ours.topUpCents}, card refunds ${ours.refundCents} (cents). WiPay: ${theirs ? `top-ups ${theirs.topUpCents}, refunds ${theirs.refundCents}` : `no report (${error})`}.`)
  return row
}

async function alertAdmins(subject: string, text: string) {
  const admins = await prisma.user.findMany({ where: { role: 'ADMIN', deletedAt: null }, select: { id: true, email: true } })
  await Promise.all(admins.map(a => notifyUser(a.id, 'bookings', `admin:${subject}`, { title: subject, body: text.slice(0, 160), url: '/biz/admin' }, { whatsapp: false }).catch(() => false)))
  if (emailConfigured()) await Promise.all(admins.map(a => send({ to: a.email, subject, text, html: `<p>${text}</p>` }).catch(() => false)))
}

/** Cron: Monday's batch, yesterday's reconciliation. */
export async function runPayoutJobs(at = new Date()) {
  const batch = await buildPayoutBatch(at)
  const yesterday = jmDay(new Date(at.getTime() - 86_400_000))
  const done = await prisma.reconciliation.findUnique({ where: { day: yesterday } })
  const rec = done ? null : await reconcileDay(yesterday).catch(err => { console.error('Reconciliation failed:', err); return null })
  // Monthly statements go out on the 1st (Spec 7).
  const { runStatementJobs } = await import('@/lib/statements')
  const statements = await runStatementJobs(at).catch(err => { console.error('Statements failed:', err); return { sent: 0 } })
  return { payouts: batch.payouts.length, reconciled: rec ? { day: rec.day, ok: rec.ok } : null, statements: statements.sent }
}

/**
 * The vendor's Money screen (Spec 7): Coming to you (money waiting out its 7
 * days, with the date each amount is ready), Next payout (what's available
 * and the Monday it's paid), Paid out, this month so far, and the monthly
 * statements. Coming to you + Next payout + Paid out = every payment, minus
 * ETA's fees and refunds.
 */
export async function vendorMoney(vendorId: string, at = new Date()) {
  const account = ACC.vendor(vendorId)
  const p = await settings('payouts')
  const [balance, payouts, waiting, paid, statements] = await Promise.all([
    vendorBalance(vendorId, at),
    prisma.payout.findMany({ where: { vendorId }, orderBy: { createdAt: 'desc' }, take: 20 }),
    prisma.moneyLine.groupBy({ by: ['availableAt'], where: { account, availableAt: { gt: at } }, _sum: { cents: true }, orderBy: { availableAt: 'asc' } }),
    prisma.payout.aggregate({ where: { vendorId, status: 'PAID' }, _sum: { cents: true } }),
    prisma.vendorStatement.findMany({ where: { vendorId }, orderBy: { month: 'desc' }, select: { month: true, sentAt: true } }),
  ])
  const byDay = new Map<string, number>()
  for (const w of waiting) {
    const d = jmDay(w.availableAt!)
    byDay.set(d, (byDay.get(d) ?? 0) + (w._sum.cents ?? 0))
  }
  // The next payout day (Jamaica): today if it's the payout day, else the next one.
  let day = jmDay(at)
  while (jmParts(jmAt(day, '12:00')).weekday !== p.payoutWeekday) day = addJmDays(day, 1)
  const rate = await getUsdToJmd()
  const minimumCents = convert(p.minimumJmdCents, 'JMD', 'USD', rate.rateMicro)
  const { monthOf, monthStatement } = await import('@/lib/statements')
  const month = await monthStatement(vendorId, monthOf(at))
  return {
    balance,
    comingToYou: { cents: balance.heldCents, byDay: Array.from(byDay, ([d, cents]) => ({ day: d, cents })).filter(x => x.cents !== 0) },
    nextPayout: { cents: balance.availableCents, day, minimumCents, belowMinimum: balance.availableCents < minimumCents },
    paidOutCents: paid._sum.cents ?? 0,
    thisMonth: { month: month.month, salesCents: month.salesCents, feesCents: month.feesCents, tipsCents: month.tipsCents, refundsCents: month.refundsCents, payoutsCents: month.payoutsCents, closingCents: month.closingCents },
    statements: statements.map(s => ({ month: s.month, sentAt: s.sentAt?.toISOString() ?? null })),
    payouts: payouts.map(p => ({ id: p.id, batchDay: p.batchDay, cents: p.cents, status: p.status, reference: p.reference, paidAt: p.paidAt?.toISOString() ?? null, statement: p.statement })),
  }
}
