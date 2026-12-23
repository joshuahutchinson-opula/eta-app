// lib/table-split.ts — Splitting at the table (Spec 4). The payer taps Split
// in Scan & Pay and shares the bill with the people at the table. Each person
// pays their part to the vendor from their own wallet; the vendor sees one
// bill, marked paid when the last part lands. No money moves between guests.
//
//   ITEMS   "Pay for what I had" (the default when the bill has items): each
//           person taps what they ordered; a shared item is split evenly
//           between everyone who taps it; tax and service charge are shared
//           in proportion to each person's items. Once someone has paid, the
//           picks are fixed, so every part stays exact.
//   AMOUNT  "Enter my amount": each person types what they owe, never more
//           than what's left; the bill closes at exactly zero.
//   EVEN    The total divided by the people chosen (odd cents to the first).
//
// Each person adds their own tip, which isn't part of the split. Parts still
// unpaid 20 minutes after the split started are paid, once, by the person who
// started it, who sees who didn't pay (their crew does too).
import type { Bill, TableSplit } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { settings } from '@/lib/settings'
import { paymentsLive } from '@/lib/flags'
import { allocate, formatCents } from '@/lib/money'
import { payFromWallet, WalletError, type TxClient } from '@/lib/wallet-pay'
import { planBoosts } from '@/lib/points-ledger'
import { notifyUser } from '@/lib/notify'
import { shortName } from '@/lib/privacy'
import { readPayCode, scanPayCode } from '@/lib/biz-pay'
import { SplitError } from '@/lib/splits'

export type SplitMode = 'ITEMS' | 'AMOUNT' | 'EVEN'
interface Line { name: string; priceCents: number; qty: number }

function linesOf(bill: Pick<Bill, 'items'> | null): Line[] {
  const items = Array.isArray(bill?.items) ? (bill!.items as unknown as Line[]) : []
  return items.filter(i => i && Number.isInteger(i.priceCents) && Number.isInteger(i.qty) && i.qty > 0)
}
const lineCents = (l: Line) => l.priceCents * l.qty
/** A bill can be split by items when its lines, tax and service add up to it. */
function itemsAddUp(bill: Bill | null): boolean {
  const lines = linesOf(bill)
  return Boolean(bill && lines.length && lines.reduce((n, l) => n + lineCents(l), 0) + bill.taxCents + bill.serviceCents === bill.amountCents)
}

/** The payer taps Split: from the scanned pay code (with or without a bill). Others join the same split. */
export async function startTableSplit(userId: string, input: { code: string; mode?: SplitMode; totalCents?: number; people?: string[] }, now = new Date()) {
  if (!paymentsLive()) throw new SplitError('Coming soon', 'COMING_SOON', 403)
  readPayCode(input.code)
  const scan = await scanPayCode(input.code)
  const bill = scan.bill ? await prisma.bill.findUniqueOrThrow({ where: { id: scan.bill.id } }) : null
  if (bill) {
    const open = await prisma.tableSplit.findUnique({ where: { billId: bill.id } })
    if (open) return splitView(open.id, userId)
  }
  const w = await settings('wallet')
  const total = bill ? bill.amountCents : Math.round(input.totalCents ?? 0)
  if (total < w.minPaymentCents || total > w.maxPaymentCents) throw new SplitError(`Payments are between US$${w.minPaymentCents / 100} and US$${w.maxPaymentCents / 100}`, 'BAD_AMOUNT', 400)
  const mode: SplitMode = input.mode ?? (itemsAddUp(bill) ? 'ITEMS' : 'AMOUNT')
  if (mode === 'ITEMS' && !itemsAddUp(bill)) throw new SplitError('This bill has no items to pick from: enter your amount or split evenly', 'NO_ITEMS', 400)
  const people = mode === 'EVEN' ? Array.from(new Set([userId, ...(input.people ?? [])])) : []
  if (mode === 'EVEN' && people.length < 2) throw new SplitError('Pick the people to split with', 'NO_ONE', 400)
  const minutes = (await settings('bookings')).tableSplitMinutes
  try {
    const split = await prisma.tableSplit.create({ data: { vendorId: scan.vendor.id, billId: bill?.id ?? null, startedById: userId, mode, totalCents: total, people, expiresAt: new Date(now.getTime() + minutes * 60_000) } })
    if (mode === 'EVEN') {
      await Promise.all(people.filter(p => p !== userId).map(p => notifyUser(p, 'crew', `tsplit:${split.id}:ask:${p}`, { title: `Pay your part of the bill at ${scan.vendor.name}`, body: 'One tap from your ETA Wallet.', url: `/pay/split/${split.id}` }).catch(() => false)))
    }
    return splitView(split.id, userId)
  } catch (e) {
    // Two people tapped Split on the same bill at once: one split.
    if ((e as { code?: string }).code === 'P2002' && bill) return splitView((await prisma.tableSplit.findUniqueOrThrow({ where: { billId: bill.id } })).id, userId)
    throw e
  }
}

/** "Pay for what I had": the lines this person had (replacing their earlier picks). Fixed once anyone has paid. */
export async function claimLines(userId: string, splitId: string, lines: number[]) {
  const split = await prisma.tableSplit.findUnique({ where: { id: splitId } })
  if (!split || split.mode !== 'ITEMS') throw new SplitError('Not found', 'NOT_FOUND', 404)
  if (split.status !== 'OPEN') throw new SplitError('This bill is already paid', 'CLOSED')
  const bill = split.billId ? await prisma.bill.findUnique({ where: { id: split.billId } }) : null
  const count = linesOf(bill).length
  const picks = Array.from(new Set(lines)).filter(i => Number.isInteger(i) && i >= 0 && i < count)
  await prisma.$transaction(async tx => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'tsplit:' + splitId}))`
    if (await tx.tableSplitPart.count({ where: { splitId } })) throw new SplitError('Someone has already paid, so the picks are fixed', 'PICKS_FIXED')
    await tx.tableSplitClaim.deleteMany({ where: { splitId, userId } })
    if (picks.length) await tx.tableSplitClaim.createMany({ data: picks.map(line => ({ splitId, line, userId })) })
  })
  return splitView(splitId, userId)
}

/**
 * Each person's part with "Pay for what I had": their items, an even share of
 * shared items (odd cents to whoever tapped first), and tax and service in
 * proportion to their items. The parts add up exactly to the bill.
 */
export async function itemParts(db: TxClient | typeof prisma, split: TableSplit): Promise<{ parts: Map<string, number>; unclaimed: number[] }> {
  const bill = split.billId ? await db.bill.findUnique({ where: { id: split.billId } }) : null
  const lines = linesOf(bill)
  const claims = await db.tableSplitClaim.findMany({ where: { splitId: split.id }, orderBy: [{ createdAt: 'asc' }, { userId: 'asc' }] })
  const items = new Map<string, number>()
  const unclaimed: number[] = []
  lines.forEach((l, i) => {
    const who = claims.filter(c => c.line === i).map(c => c.userId)
    if (!who.length) { unclaimed.push(i); return }
    allocate(lineCents(l), who.map(() => 1)).forEach((c, k) => items.set(who[k], (items.get(who[k]) ?? 0) + c))
  })
  const parts = new Map(items)
  const extra = split.totalCents - lines.reduce((n, l) => n + lineCents(l), 0)
  const people = Array.from(items.keys())
  if (extra > 0 && people.length && people.some(p => (items.get(p) ?? 0) > 0)) {
    allocate(extra, people.map(p => items.get(p) ?? 0)).forEach((c, k) => parts.set(people[k], (parts.get(people[k]) ?? 0) + c))
  }
  return { parts, unclaimed }
}

/** One person pays their part (plus their own tip) to the vendor from their own wallet. */
export async function payPart(userId: string, splitId: string, input: { cents?: number; tipCents?: number; requestKey?: string | null } = {}, now = new Date()) {
  if (!paymentsLive()) throw new SplitError('Coming soon', 'COMING_SOON', 403)
  const split = await prisma.tableSplit.findUnique({ where: { id: splitId } })
  if (!split) throw new SplitError('Not found', 'NOT_FOUND', 404)
  const vendor = await prisma.vendor.findUniqueOrThrow({ where: { id: split.vendorId }, select: { id: true, name: true, city: true, indoor: true } })
  const boosts = await planBoosts(userId, vendor)
  let paidId: string
  let closed = false
  try {
    const out = await prisma.$transaction(async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'tsplit:' + splitId}))`
      const s = await tx.tableSplit.findUniqueOrThrow({ where: { id: splitId } })
      if (s.status !== 'OPEN') throw new SplitError('This bill is already paid', 'CLOSED')
      if (await tx.tableSplitPart.findUnique({ where: { splitId_userId_kind: { splitId, userId, kind: 'PART' } } })) throw new SplitError('You’ve already paid your part', 'ALREADY_PAID')
      const paidSoFar = (await tx.tableSplitPart.aggregate({ where: { splitId }, _sum: { cents: true } }))._sum.cents ?? 0
      const left = s.totalCents - paidSoFar
      let cents: number
      if (s.mode === 'ITEMS') {
        const { parts, unclaimed } = await itemParts(tx, s)
        if (unclaimed.length) throw new SplitError('Every item has to be picked by someone first', 'NOT_ALL_PICKED', 409, { unclaimed })
        cents = parts.get(userId) ?? 0
        if (cents <= 0) throw new SplitError('Tap what you had first', 'NOTHING_PICKED', 400)
      } else if (s.mode === 'EVEN') {
        const i = s.people.indexOf(userId)
        if (i < 0) throw new SplitError('You’re not on this split', 'NOT_ON_SPLIT', 403)
        cents = allocate(s.totalCents, s.people.map(() => 1))[i]
      } else {
        cents = Math.round(input.cents ?? 0)
        if (cents <= 0) throw new SplitError('Enter your amount', 'BAD_AMOUNT', 400)
        if (cents > left) throw new SplitError(`That’s more than what’s left (${formatCents(left, 'USD')})`, 'TOO_MUCH', 400, { leftCents: left })
      }
      if (cents > left) throw new SplitError('That’s more than what’s left', 'TOO_MUCH', 400, { leftCents: left })
      const paid = await payFromWallet(tx, { userId, cents, tipCents: Math.max(0, Math.round(input.tipCents ?? 0)), description: vendor.name, vendorId: vendor.id, billId: s.billId, requestKey: input.requestKey ?? null, boosts })
      await tx.tableSplitPart.create({ data: { splitId, userId, cents, tipCents: Math.max(0, Math.round(input.tipCents ?? 0)), transactionId: paid.id } })
      const done = left - cents === 0
      if (done) await closeSplit(tx, s, userId, paid.id, now)
      return { paid, done }
    })
    paidId = out.paid.id
    closed = out.done
  } catch (e) {
    if (e instanceof WalletError) throw new SplitError('Top up your wallet to pay your part', 'WALLET_SHORT', 402, { shortCents: e.shortCents })
    throw e
  }
  const { afterVendorPayment } = await import('@/lib/pay-after')
  await afterVendorPayment(paidId).catch(() => {})
  if (closed) await billPaidNotice(splitId)
  return splitView(splitId, userId)
}

async function closeSplit(tx: TxClient, s: TableSplit, lastPayerId: string, transactionId: string, now: Date) {
  await tx.tableSplit.update({ where: { id: s.id }, data: { status: 'CLOSED', closedAt: now } })
  if (s.billId) await tx.bill.updateMany({ where: { id: s.billId, status: 'OPEN' }, data: { status: 'PAID', paidById: lastPayerId, paidAt: now, transactionId } })
}

/** The vendor sees one bill, marked paid when the last part lands. */
async function billPaidNotice(splitId: string) {
  const s = await prisma.tableSplit.findUniqueOrThrow({ where: { id: splitId }, include: { parts: true } })
  const members = await prisma.businessMember.findMany({ where: { vendorId: s.vendorId, removedAt: null }, select: { userId: true } })
  const tips = s.parts.reduce((n, p) => n + p.tipCents, 0)
  const title = `Bill paid: ${formatCents(s.totalCents, 'USD')}${tips ? ` + ${formatCents(tips, 'USD')} tips` : ''}`
  await Promise.all(members.map(m => notifyUser(m.userId, 'bookings', `tsplit:${s.id}:paid:${m.userId}`, { title, body: `Split ${s.parts.length} ways in ETA`, url: `/biz/${s.vendorId}` }, { whatsapp: false }).catch(() => false)))
}

/** Who should have paid and hasn't: the people who picked items, or the people chosen. */
async function unpaidPeople(splitId: string): Promise<string[]> {
  const s = await prisma.tableSplit.findUniqueOrThrow({ where: { id: splitId }, include: { parts: true, claims: true } })
  const paid = new Set(s.parts.filter(p => p.kind === 'PART').map(p => p.userId))
  const expected = s.mode === 'EVEN' ? s.people : s.mode === 'ITEMS' ? Array.from(new Set(s.claims.map(c => c.userId))) : []
  return expected.filter(id => !paid.has(id) && id !== s.startedById)
}

/** Cron: after 20 minutes, the person who started the split pays what's left, once, from their own wallet. */
export async function runTableSplitJobs(now = new Date()) {
  const due = await prisma.tableSplit.findMany({ where: { status: 'OPEN', expiresAt: { lte: now } }, select: { id: true } })
  let covered = 0
  for (const d of due) if (await coverRest(d.id, now)) covered++
  return { covered }
}

async function coverRest(splitId: string, now: Date): Promise<boolean> {
  const s0 = await prisma.tableSplit.findUniqueOrThrow({ where: { id: splitId } })
  const vendor = await prisma.vendor.findUniqueOrThrow({ where: { id: s0.vendorId }, select: { name: true } })
  let rest = 0
  try {
    rest = await prisma.$transaction(async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'tsplit:' + splitId}))`
      const s = await tx.tableSplit.findUniqueOrThrow({ where: { id: splitId } })
      if (s.status !== 'OPEN') return -1
      const paidSoFar = (await tx.tableSplitPart.aggregate({ where: { splitId }, _sum: { cents: true } }))._sum.cents ?? 0
      const left = s.totalCents - paidSoFar
      if (left <= 0) { await tx.tableSplit.update({ where: { id: s.id }, data: { status: 'CLOSED', closedAt: now } }); return 0 }
      const paid = await payFromWallet(tx, { userId: s.startedById, cents: left, description: vendor.name, vendorId: s.vendorId, billId: s.billId, requestKey: `tsplit-cover:${s.id}` })
      await tx.tableSplitPart.create({ data: { splitId, userId: s.startedById, cents: left, kind: 'COVER', transactionId: paid.id } })
      await closeSplit(tx, s, s.startedById, paid.id, now)
      return left
    })
  } catch (e) {
    if (e instanceof WalletError) {
      // Short: they're asked to top up; the next run tries again.
      await notifyUser(s0.startedById, 'crew', `tsplit:${splitId}:short`, { title: `Top up to finish the bill at ${vendor.name}`, body: 'Some parts weren’t paid, and your wallet is short of what’s left.', url: `/pay/split/${splitId}` }).catch(() => false)
      return false
    }
    throw e
  }
  if (rest < 0) return false
  if (rest > 0) {
    const unpaid = await unpaidPeople(splitId)
    const users = await prisma.user.findMany({ where: { id: { in: unpaid } }, select: { id: true, name: true } })
    const names = users.map(u => shortName(u.name)).join(', ')
    await notifyUser(s0.startedById, 'crew', `tsplit:${splitId}:covered`, { title: `You paid the ${formatCents(rest, 'USD')} left at ${vendor.name}`, body: names ? `Not paid: ${names}` : 'Some parts weren’t paid.', url: `/pay/split/${splitId}` }).catch(() => false)
    // Their crew sees it too; no money moves between guests.
    const starter = await prisma.user.findUnique({ where: { id: s0.startedById }, select: { name: true } })
    await Promise.all(users.map(u => notifyUser(u.id, 'crew', `tsplit:${splitId}:unpaid:${u.id}`, { title: `${shortName(starter?.name) ?? 'Your crew'} paid the rest of the bill at ${vendor.name}`, body: 'Your part wasn’t paid in ETA.', url: `/pay/split/${splitId}` }).catch(() => false)))
  }
  await billPaidNotice(splitId)
  return rest > 0
}

/** What each person sees: the bill, the lines and who picked them, their part, what's left, who has paid. */
export async function splitView(splitId: string, userId: string) {
  const s = await prisma.tableSplit.findUnique({ where: { id: splitId }, include: { parts: true, claims: true } })
  if (!s) throw new SplitError('Not found', 'NOT_FOUND', 404)
  const bill = s.billId ? await prisma.bill.findUnique({ where: { id: s.billId } }) : null
  const vendor = await prisma.vendor.findUnique({ where: { id: s.vendorId }, select: { name: true } })
  const ids = Array.from(new Set([s.startedById, ...s.people, ...s.parts.map(p => p.userId), ...s.claims.map(c => c.userId)]))
  const users = await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })
  const name = (id: string) => shortName(users.find(u => u.id === id)?.name) ?? 'Someone'
  const paidCents = s.parts.reduce((n, p) => n + p.cents, 0)
  let mine: number | null = null
  if (s.mode === 'ITEMS') mine = (await itemParts(prisma, s)).parts.get(userId) ?? null
  else if (s.mode === 'EVEN') mine = s.people.includes(userId) ? allocate(s.totalCents, s.people.map(() => 1))[s.people.indexOf(userId)] : null
  const myPart = s.parts.find(p => p.userId === userId && p.kind === 'PART')
  return {
    id: s.id, vendor: vendor?.name ?? '', mode: s.mode, status: s.status, totalCents: s.totalCents, paidCents, leftCents: s.totalCents - paidCents,
    expiresAt: s.expiresAt.toISOString(), startedBy: name(s.startedById), isStarter: s.startedById === userId,
    taxCents: bill?.taxCents ?? 0, serviceCents: bill?.serviceCents ?? 0,
    lines: linesOf(bill).map((l, i) => ({ index: i, name: l.name, qty: l.qty, cents: lineCents(l), pickedBy: s.claims.filter(c => c.line === i).map(c => name(c.userId)), mine: s.claims.some(c => c.line === i && c.userId === userId) })),
    people: s.people.map(id => ({ name: name(id), paid: s.parts.some(p => p.userId === id && p.kind === 'PART') })),
    paid: s.parts.map(p => ({ name: name(p.userId), cents: p.cents, cover: p.kind === 'COVER', mine: p.userId === userId })),
    myPartCents: myPart ? myPart.cents : mine,
    iPaid: Boolean(myPart),
  }
}
