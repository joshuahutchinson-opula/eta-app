// lib/wallet.ts — the ETA Wallet (Spec 1 "ETA Wallet: topping up and getting
// money back"): topping up by card through WiPay, "Top up $X and pay", the
// limits, and sending the leftover back to the card(s) it came from.
//
//   startTopUp      checks the limits, records a PENDING top-up, opens WiPay's checkout
//   confirmTopUp    WiPay's confirmation (return or callback): only a confirmed,
//                   3D Secure top-up for the right amount reaches the wallet; a
//                   repeated confirmation is ignored; a different amount waits
//                   for an admin; three declines in a row pause top-ups for 24 h
//   refundWalletBalance  the leftover, newest top-up first, never more than
//                   each top-up; credit never goes to a card; money tied to an
//                   open booking or problem is held back until it closes
import { prisma } from '@/lib/prisma'
import { settings } from '@/lib/settings'
import { ACC, lockUser, post, syncWallet, walletParts } from '@/lib/ledger'
import { bps } from '@/lib/money'
import { wipay, type Confirmation } from '@/lib/wipay'
import { jmDay, jmDayStart } from '@/lib/jm-time'
import { notifyUser } from '@/lib/notify'
import { WalletError } from '@/lib/wallet-pay'
import type { Prisma } from '@prisma/client'

/** The balance in cents (card money and credit). */
export async function walletBalanceCents(userId: string): Promise<number> {
  return (await walletParts(prisma, userId)).totalCents
}

export class TopUpError extends Error {
  constructor(message: string, public code: string, public status = 400) { super(message) }
}

/** What the card is charged on top for a top-up ("Card processing", paid by the customer for now). */
export async function topUpFeeCents(amountCents: number): Promise<number> {
  const f = await settings('fees')
  if (f.topUpFeePaidBy !== 'customer') return 0
  return bps(amountCents, f.topUpFeeBps) + f.topUpFeeFixedCents
}

/** A top-up that hasn't been answered within this long no longer counts toward the limits. */
const PENDING_COUNTS_MS = 60 * 60_000
/** "Top up $X and pay" finishes the payment if the top-up is confirmed within this long (the customer is still at the counter). */
export const PAY_AFTER_TOPUP_MS = 10 * 60_000

export interface PayIntent { kind: 'vendor'; vendorId: string; staffId: string | null; billId: string | null; amountCents: number; tipCents: number; currency: 'USD' | 'JMD'; requestKey: string }

export async function startTopUp(userId: string, input: { amountCents: number; requestKey: string; intent?: PayIntent | null; exact?: boolean }, now = new Date()) {
  const w = await settings('wallet')
  const existing = await prisma.topUp.findUnique({ where: { userId_requestKey: { userId, requestKey: input.requestKey } } })
  if (existing) return describeTopUp(existing, null)
  const amountCents = Math.round(input.amountCents)
  // "Top up $X and pay" tops up exactly the shortfall, even under the usual minimum.
  if (amountCents <= 0 || (!input.exact && amountCents < w.minTopUpCents)) throw new TopUpError(`Top up at least US$${w.minTopUpCents / 100}`, 'TOO_SMALL')
  const u = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { name: true, email: true, topUpsPausedUntil: true } })
  if (u.topUpsPausedUntil && u.topUpsPausedUntil > now) throw new TopUpError('Top-ups are paused for 24 hours after three declined cards', 'TOPUPS_PAUSED', 403)
  const since = new Date(now.getTime() - PENDING_COUNTS_MS)
  const [parts, pending, today] = await Promise.all([
    walletParts(prisma, userId),
    prisma.topUp.aggregate({ where: { userId, status: 'PENDING', createdAt: { gte: since } }, _sum: { amountCents: true } }),
    prisma.topUp.findMany({ where: { userId, createdAt: { gte: jmDayStart(jmDay(now)) }, OR: [{ status: 'CONFIRMED' }, { status: 'PENDING', createdAt: { gte: since } }] }, select: { amountCents: true, confirmedCents: true, status: true } }),
  ])
  const pendingCents = pending._sum.amountCents ?? 0
  if (parts.totalCents + pendingCents + amountCents > w.maxBalanceCents) {
    throw new TopUpError(`Your wallet can hold up to US$${w.maxBalanceCents / 100}`, 'OVER_BALANCE_LIMIT')
  }
  const todayCents = today.reduce((s, t) => s + (t.status === 'CONFIRMED' ? t.confirmedCents ?? t.amountCents : t.amountCents), 0)
  if (todayCents + amountCents > w.maxTopUpsPerDayCents) {
    throw new TopUpError(`You can top up up to US$${w.maxTopUpsPerDayCents / 100} a day`, 'OVER_DAILY_LIMIT')
  }
  const feeCents = await topUpFeeCents(amountCents)
  const t = await prisma.topUp.create({ data: { userId, amountCents, feeCents, requestKey: input.requestKey, intent: (input.intent ?? undefined) as Prisma.InputJsonValue | undefined, createdAt: now } })
  const checkout = await wipay().startCheckout({ topUpId: t.id, totalCents: amountCents + feeCents, customer: { name: u.name, email: u.email } })
  return describeTopUp(t, checkout.url)
}

function describeTopUp(t: { id: string; amountCents: number; feeCents: number; status: string }, checkoutUrl: string | null) {
  return { topUpId: t.id, amountCents: t.amountCents, feeCents: t.feeCents, totalCents: t.amountCents + t.feeCents, status: t.status, checkoutUrl }
}

export interface ConfirmResult { status: 'CONFIRMED' | 'DECLINED' | 'FAILED_3DS' | 'REVIEW' | 'DUPLICATE' | 'UNKNOWN'; topUpId?: string; paid?: { transactionId: string } | null; payAgain?: boolean }

/** WiPay's answer for a top-up. Safe to receive any number of times. */
export async function confirmTopUp(c: Confirmation, now = new Date()): Promise<ConfirmResult> {
  const t = await prisma.topUp.findUnique({ where: { id: c.topUpId } })
  if (!t) return { status: 'UNKNOWN' }
  if (t.status !== 'PENDING') return { status: 'DUPLICATE', topUpId: t.id }
  const base = { wipayRef: c.wipayRef, threeDS: c.threeDS, confirmedAt: now }
  const settle = async (status: 'DECLINED' | 'FAILED_3DS' | 'REVIEW', extra: Prisma.TopUpUpdateManyMutationInput = {}) => {
    const done = await prisma.topUp.updateMany({ where: { id: t.id, status: 'PENDING' }, data: { status, ...base, ...extra } })
    return done.count > 0
  }
  try {
    if (c.status !== 'success') {
      if (!(await settle('DECLINED', { declineReason: c.reason ?? 'Declined' }))) return { status: 'DUPLICATE', topUpId: t.id }
      // Three declined cards in a row: top-ups paused for 24 hours (Spec 1 Fraud).
      const last = await prisma.topUp.findMany({ where: { userId: t.userId, status: { not: 'PENDING' } }, orderBy: { createdAt: 'desc' }, take: 3, select: { status: true } })
      if (last.length === 3 && last.every(x => x.status === 'DECLINED')) {
        await prisma.user.update({ where: { id: t.userId }, data: { topUpsPausedUntil: new Date(now.getTime() + 24 * 3600_000) } })
        const { flagAccount } = await import('@/lib/points-ledger')
        await flagAccount(prisma, t.userId, 'card_declines', { topUpId: t.id })
      }
      return { status: 'DECLINED', topUpId: t.id }
    }
    const w = await settings('wallet')
    if (w.require3ds && c.threeDS !== 'Y') {
      await settle('FAILED_3DS', { declineReason: '3D Secure was not completed' })
      return { status: 'FAILED_3DS', topUpId: t.id }
    }
    if (c.totalCents !== t.amountCents + t.feeCents) {
      // Held for an admin to review; nothing reaches the wallet until it's resolved.
      if (await settle('REVIEW', { confirmedCents: c.totalCents, declineReason: `WiPay confirmed ${c.totalCents} cents; asked ${t.amountCents + t.feeCents}` })) {
        await prisma.fraudAlert.create({ data: { userId: t.userId, kind: 'topup_amount', detail: { topUpId: t.id, askedCents: t.amountCents + t.feeCents, confirmedCents: c.totalCents, wipayRef: c.wipayRef } } })
      }
      return { status: 'REVIEW', topUpId: t.id }
    }
    const credited = await prisma.$transaction(async tx => {
      const claimed = await tx.topUp.updateMany({ where: { id: t.id, status: 'PENDING' }, data: { status: 'CONFIRMED', confirmedCents: t.amountCents, ...base } })
      if (!claimed.count) return false
      await lockUser(tx, t.userId)
      await tx.transaction.create({ data: { userId: t.userId, amount: t.amountCents / 100, amountCents: t.amountCents, type: 'TOPUP', status: 'COMPLETED', rail: 'card', description: 'Top-up', topUpId: t.id } })
      await post(tx, [
        { account: ACC.wallet(t.userId), cents: t.amountCents, kind: 'topup', topUpId: t.id },
        { account: ACC.wipay, cents: -t.amountCents, kind: 'topup', topUpId: t.id },
      ])
      await syncWallet(tx, t.userId)
      return true
    })
    if (!credited) return { status: 'DUPLICATE', topUpId: t.id }
  } catch (e) {
    // The same WiPay reference twice (a duplicate callback racing): one top-up.
    if ((e as { code?: string }).code === 'P2002') return { status: 'DUPLICATE', topUpId: t.id }
    throw e
  }
  // "Top up $X and pay": the payment goes through the moment the top-up is confirmed.
  const intent = t.intent as PayIntent | null
  if (!intent) return { status: 'CONFIRMED', topUpId: t.id }
  if (now.getTime() - t.createdAt.getTime() > PAY_AFTER_TOPUP_MS) {
    await prisma.topUp.update({ where: { id: t.id }, data: { intentResult: 'PAY_AGAIN' } })
    await notifyUser(t.userId, 'bookings', `topup:${t.id}:pay-again`, { title: 'Your top-up landed', body: 'The payment wasn’t made. Scan the vendor’s code to pay again.', url: '/pay' })
    return { status: 'CONFIRMED', topUpId: t.id, paid: null, payAgain: true }
  }
  try {
    const { payVendor } = await import('@/lib/biz-pay')
    const r = await payVendor({ userId: t.userId, vendorId: intent.vendorId, staffId: intent.staffId, billId: intent.billId, amountCents: intent.amountCents, tipCents: intent.tipCents, currency: intent.currency, requestKey: intent.requestKey })
    await prisma.topUp.update({ where: { id: t.id }, data: { intentResult: `PAID:${r.tx.id}` } })
    if (!r.repeated) {
      const { afterVendorPayment } = await import('@/lib/pay-after')
      await afterVendorPayment(r.tx.id).catch(err => console.error('After-payment step failed:', err))
    }
    return { status: 'CONFIRMED', topUpId: t.id, paid: { transactionId: r.tx.id } }
  } catch (e) {
    await prisma.topUp.update({ where: { id: t.id }, data: { intentResult: `FAILED:${e instanceof Error ? e.message : 'error'}`.slice(0, 200) } })
    await notifyUser(t.userId, 'bookings', `topup:${t.id}:pay-again`, { title: 'Your top-up landed', body: 'The payment couldn’t be made. Scan the vendor’s code to pay again.', url: '/pay' })
    return { status: 'CONFIRMED', topUpId: t.id, paid: null, payAgain: true }
  }
}

/** The shortfall for a payment: what "Top up $X and pay" tops up. */
export async function shortfallCents(userId: string, totalCents: number): Promise<number> {
  const have = (await walletParts(prisma, userId)).totalCents
  return Math.max(0, totalCents - have)
}

// ── Getting money back ───────────────────────────────────────────────────

/**
 * Money tied to something still open (Spec 1 "What's held back"): bookings
 * waiting for the vendor's answer that will take money when accepted, and
 * payments with a problem reported that isn't resolved.
 */
export async function heldBackCents(userId: string): Promise<number> {
  const [bookings, problems] = await Promise.all([
    prisma.booking.findMany({ where: { userId, status: { in: ['REQUESTED', 'PENDING'] }, payment: { in: ['PAY_NOW', 'DEPOSIT'] } }, select: { payment: true, priceCents: true, depositCents: true, paidCents: true } }),
    prisma.paymentProblem.findMany({ where: { userId, status: 'OPEN' }, select: { transactionId: true } }),
  ])
  const due = bookings.reduce((s, b) => s + Math.max(0, (b.payment === 'DEPOSIT' ? b.depositCents : b.priceCents) - b.paidCents), 0)
  const txs = problems.length ? await prisma.transaction.findMany({ where: { id: { in: problems.map(p => p.transactionId) } }, select: { amount: true } }) : []
  return due + txs.reduce((s, t) => s + Math.round(t.amount * 100), 0)
}

export interface RefundResult { refundedCents: number; heldCents: number; status: 'SENT' | 'NOTHING' | 'HELD'; sentAt?: string; bankTransferCents?: number }

type RefundReason = 'requested' | 'trip_end' | 'trip_cancelled' | 'account_closed' | 'after_refund' | 'held_released'

/**
 * Sends the wallet's card money back to the card(s) it came from, newest
 * top-up first and never more than each top-up was (Spec 1). Credit stays
 * (it's never refunded to a card). Money tied to an open booking or problem
 * is held back and goes out when that closes. A paused account's refund
 * waits for the fraud review (Spec 6).
 */
export async function refundWalletBalance(userId: string, reason: RefundReason): Promise<RefundResult> {
  const held = await heldBackCents(userId)
  const planned = await prisma.$transaction(async tx => {
    await lockUser(tx, userId)
    const u = await tx.user.findUniqueOrThrow({ where: { id: userId }, select: { pausedAt: true } })
    const { cardCents } = await walletParts(tx, userId)
    const none: Array<{ refundId: string; topUpId: string | null; cents: number }> = []
    if (cardCents <= 0) return { pieces: none, heldCents: 0 }
    if (u.pausedAt) return { pieces: none, heldCents: cardCents }
    const sendable = Math.max(0, cardCents - held)
    if (sendable <= 0) return { pieces: none, heldCents: cardCents }
    const topUps = await tx.topUp.findMany({ where: { userId, status: 'CONFIRMED', chargedBack: false }, orderBy: [{ confirmedAt: 'desc' }, { createdAt: 'desc' }] })
    let left = sendable
    const pieces = none
    for (const t of topUps) {
      if (left <= 0) break
      const room = (t.confirmedCents ?? t.amountCents) - t.refundedCents
      const cents = Math.min(room, left)
      if (cents <= 0) continue
      const ok = await tx.topUp.updateMany({ where: { id: t.id, refundedCents: t.refundedCents }, data: { refundedCents: { increment: cents } } })
      if (!ok.count) throw new WalletError('The wallet changed; try again')
      const r = await tx.cardRefund.create({ data: { userId, topUpId: t.id, cents, status: 'SENDING', reason } })
      pieces.push({ refundId: r.id, topUpId: t.id, cents })
      left -= cents
    }
    if (left > 0) {
      // Money from before the ledger (no top-up behind it): ETA sends it by bank transfer.
      const r = await tx.cardRefund.create({ data: { userId, topUpId: null, cents: left, status: 'BANK_TRANSFER', reason } })
      pieces.push({ refundId: r.id, topUpId: null, cents: left })
    }
    const total = pieces.reduce((s, p) => s + p.cents, 0)
    const row = await tx.transaction.create({ data: { userId, amount: total / 100, amountCents: total, type: 'REFUND', status: 'COMPLETED', rail: 'card', description: `Wallet refund (${reason.replace(/_/g, ' ')})` } })
    await post(tx, pieces.flatMap(p => [
      { account: ACC.wallet(userId), cents: -p.cents, kind: 'card_refund', transactionId: row.id, topUpId: p.topUpId },
      { account: ACC.wipay, cents: p.cents, kind: 'card_refund', transactionId: row.id, topUpId: p.topUpId },
    ]))
    await syncWallet(tx, userId)
    return { pieces, heldCents: cardCents - total }
  })
  const waiting = planned.heldCents > 0 && reason !== 'requested' && reason !== 'account_closed'
  await prisma.user.update({ where: { id: userId }, data: { leftoverPending: waiting } })
  if (!planned.pieces.length) return { refundedCents: 0, heldCents: planned.heldCents, status: planned.heldCents > 0 ? 'HELD' : 'NOTHING' }

  // Each card refund goes out through WiPay (after the commit: the money has left the wallet either way).
  let bankTransferCents = 0
  const sentAt = new Date()
  for (const p of planned.pieces) {
    if (!p.topUpId) { bankTransferCents += p.cents; continue }
    const t = await prisma.topUp.findUniqueOrThrow({ where: { id: p.topUpId } })
    const r = await wipay().refundCard({ wipayRef: t.wipayRef ?? '', cents: p.cents, topUpId: t.id, confirmedAt: t.confirmedAt ?? t.createdAt }).catch(e => ({ ok: false as const, tooOld: false, error: e instanceof Error ? e.message : 'WiPay error' }))
    if (r.ok) await prisma.cardRefund.update({ where: { id: p.refundId }, data: { status: 'SENT', wipayRef: r.ref, sentAt } })
    else if (r.tooOld) { bankTransferCents += p.cents; await prisma.cardRefund.update({ where: { id: p.refundId }, data: { status: 'BANK_TRANSFER', error: r.error } }) }
    else await prisma.cardRefund.update({ where: { id: p.refundId }, data: { status: 'FAILED', error: r.error } })
  }
  const refundedCents = planned.pieces.reduce((s, p) => s + p.cents, 0)
  const key = planned.pieces[0].refundId
  if (bankTransferCents > 0) {
    await notifyUser(userId, 'trips', `wallet-bank:${key}`, { title: 'Part of your refund comes by bank transfer', body: 'Some of your balance is too old to go back to the card, so ETA will send it by bank transfer and contact you for the details.', url: '/wallet' })
  }
  await notifyUser(userId, 'trips', `wallet-refund:${key}`, { title: 'Refund sent', body: 'Your ETA Wallet balance is on its way back to your card. Banks usually take a few working days.', url: '/wallet' })
  return { refundedCents, heldCents: planned.heldCents, status: 'SENT', sentAt: sentAt.toISOString(), ...(bankTransferCents ? { bankTransferCents } : {}) }
}

/** Is the person's trip over (so refunds go straight to the card)? Locals and people keeping a balance: no. */
async function tripIsOver(userId: string): Promise<boolean> {
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { keepWalletBalance: true, travelerType: true } })
  if (!u || u.keepWalletBalance || u.travelerType === 'LOCAL') return false
  const live = await prisma.trip.count({ where: { state: { in: ['UPCOMING', 'ACTIVE'] }, members: { some: { userId, status: { notIn: ['left', 'removed'] } } } } })
  if (live) return false
  return (await prisma.trip.count({ where: { state: { in: ['ENDED', 'CANCELLED'] }, members: { some: { userId } } } })) > 0
}

/** After a refund lands in the wallet: if the trip has ended or been cancelled, it goes straight on to the card. */
export async function afterWalletRefund(userId: string, _paymentId?: string, _cents?: number): Promise<RefundResult | null> {
  void _paymentId; void _cents
  if (!(await tripIsOver(userId))) return null
  return refundWalletBalance(userId, 'after_refund')
}

/** Something that was holding money back closed: send what's now free (if a trip-end refund was waiting). */
export async function releaseHeld(userId: string): Promise<RefundResult | null> {
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { leftoverPending: true, keepWalletBalance: true } })
  if (!u?.leftoverPending || u.keepWalletBalance) return null
  return refundWalletBalance(userId, 'held_released')
}

/** The cron catch-all for leftovers waiting on something that has since closed. */
export async function runLeftoverJobs(): Promise<number> {
  const users = await prisma.user.findMany({ where: { leftoverPending: true }, select: { id: true }, take: 200 })
  let sent = 0
  for (const u of users) {
    const r = await releaseHeld(u.id).catch(() => null)
    if (r?.status === 'SENT') sent++
  }
  return sent
}

/** "Keep my balance for next time" (on) or back to automatic refunds (off). */
export async function setKeepBalance(userId: string, keep: boolean) {
  await prisma.user.update({ where: { id: userId }, data: { keepWalletBalance: keep, ...(keep ? { leftoverPending: false } : {}) } })
  return { keep }
}

/** The Wallet screen: balance, credit, limits, the latest refund ("Refund sent" with its date) and pending top-ups. */
export async function walletView(userId: string) {
  const [parts, held, u, refunds, pending, w] = await Promise.all([
    walletParts(prisma, userId),
    heldBackCents(userId),
    prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { keepWalletBalance: true, topUpsPausedUntil: true, currency: true } }),
    prisma.cardRefund.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 20 }),
    prisma.topUp.findMany({ where: { userId, status: { in: ['PENDING', 'REVIEW'] } }, orderBy: { createdAt: 'desc' }, take: 5 }),
    settings('wallet'),
  ])
  const last = refunds[0]
  const batch = last ? refunds.filter(r => Math.abs(r.createdAt.getTime() - last.createdAt.getTime()) < 5000) : []
  return {
    balanceCents: parts.totalCents,
    cardCents: parts.cardCents,
    creditCents: parts.creditCents,
    heldBackCents: Math.min(held, Math.max(0, parts.cardCents)),
    keepBalance: u.keepWalletBalance,
    topUpsPausedUntil: u.topUpsPausedUntil?.toISOString() ?? null,
    currency: u.currency,
    limits: { minTopUpCents: w.minTopUpCents, quickTopUpCents: w.quickTopUpCents, maxBalanceCents: w.maxBalanceCents, maxTopUpsPerDayCents: w.maxTopUpsPerDayCents },
    lastRefund: last ? {
      cents: batch.reduce((s, r) => s + r.cents, 0),
      status: batch.some(r => r.status === 'BANK_TRANSFER') ? 'By bank transfer' : 'Refund sent',
      at: (last.sentAt ?? last.createdAt).toISOString(),
      note: 'Your bank usually takes a few working days to show it.',
    } : null,
    pendingTopUps: pending.map(t => ({ id: t.id, amountCents: t.amountCents, status: t.status, at: t.createdAt.toISOString() })),
  }
}

// ── Report a problem ─────────────────────────────────────────────────────

/** "Report a problem" on a receipt: to the vendor first, to ETA after 48 hours. Holds the amount back from leftover refunds. */
export async function reportProblem(userId: string, transactionId: string, note: string) {
  const t = await prisma.transaction.findUnique({ where: { id: transactionId } })
  if (!t || t.userId !== userId || t.type !== 'PAYMENT') throw new WalletError('Payment not found')
  const open = await prisma.paymentProblem.findFirst({ where: { transactionId, status: 'OPEN' } })
  if (open) return open
  const p = await prisma.paymentProblem.create({ data: { transactionId, userId, vendorId: t.vendorId, note } })
  if (t.vendorId) {
    const members = await prisma.businessMember.findMany({ where: { vendorId: t.vendorId, removedAt: null, role: { in: ['OWNER', 'MANAGER'] } }, select: { userId: true } })
    await Promise.all(members.map(m => notifyUser(m.userId, 'bookings', `problem:${p.id}:${m.userId}`, { title: 'A guest reported a problem', body: note.slice(0, 120), url: `/biz/${t.vendorId}` })))
  }
  return p
}

/** Closes a problem (the vendor refunded or answered, or ETA decided); held money is released. */
export async function resolveProblem(problemId: string, resolution: string) {
  const p = await prisma.paymentProblem.findUnique({ where: { id: problemId } })
  if (!p || p.status !== 'OPEN') return p
  await prisma.paymentProblem.update({ where: { id: problemId }, data: { status: 'RESOLVED', resolvedAt: new Date(), resolution } })
  await releaseHeld(p.userId)
  return prisma.paymentProblem.findUnique({ where: { id: problemId } })
}

/** Problems the vendor hasn't answered in 48 hours go to ETA. */
export async function escalateProblems(now = new Date()): Promise<number> {
  const r = await prisma.paymentProblem.updateMany({ where: { status: 'OPEN', escalatedAt: null, createdAt: { lte: new Date(now.getTime() - 48 * 3600_000) } }, data: { escalatedAt: now } })
  return r.count
}

// ── Chargebacks ──────────────────────────────────────────────────────────

/**
 * A customer disputed a top-up with their bank (Spec 1 Chargebacks). ETA
 * takes the disputed amount out of the wallet if it's still there; if it
 * was already spent the account is paused and reviewed. WiPay's fee is ETA's.
 */
export async function chargeback(topUpId: string, now = new Date()) {
  const t = await prisma.topUp.findUnique({ where: { id: topUpId } })
  if (!t || t.chargedBack || t.status !== 'CONFIRMED') return { taken: 0, short: 0 }
  return prisma.$transaction(async tx => {
    const claimed = await tx.topUp.updateMany({ where: { id: t.id, chargedBack: false }, data: { chargedBack: true } })
    if (!claimed.count) return { taken: 0, short: 0 }
    await lockUser(tx, t.userId)
    const disputed = (t.confirmedCents ?? t.amountCents) - t.refundedCents
    const { cardCents } = await walletParts(tx, t.userId)
    const taken = Math.max(0, Math.min(disputed, cardCents))
    const short = disputed - taken
    await post(tx, [
      { account: ACC.wallet(t.userId), cents: -taken, kind: 'chargeback', topUpId: t.id },
      { account: ACC.wipay, cents: taken, kind: 'chargeback', topUpId: t.id },
    ])
    await syncWallet(tx, t.userId)
    // Redeeming paused and the account reviewed (Spec 1 Fraud: a chargeback).
    const { flagAccount } = await import('@/lib/points-ledger')
    await flagAccount(tx, t.userId, 'chargeback', { topUpId: t.id, disputedCents: disputed, takenFromWalletCents: taken, alreadySpentCents: short })
    void now
    return { taken, short }
  })
}
