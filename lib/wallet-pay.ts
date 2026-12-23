// lib/wallet-pay.ts — paying from the ETA Wallet and refunding into it (Spec 1).
// Every purchase in ETA (Scan & Pay, tickets, bookings, rides, packages)
// calls payFromWallet; every refund calls refundWallet. Both write ledger
// lines (lib/ledger.ts) that add up to zero:
//   purchase  wallet −(card part), credit −(credit part), eta:fees +fee,
//             vendor +share and +tip (Held for payouts.holdDays)
//   refund    the same in reverse, in proportion to what's left of each part
// ETA credit is spent before card money. The user's row is locked first, so
// two payments on one wallet run one after the other and can't overdraw it.
import type { prisma } from '@/lib/prisma'
import { earnForPurchase, takeBackForRefund, type BoostPlan } from '@/lib/points-ledger'
import { ACC, feeBpsForVendor, heldUntil, lockUser, paymentParts, post, refundLines, splitPurchase, syncWallet, walletParts, type Line } from '@/lib/ledger'

/** The client handed to prisma.$transaction callbacks (the extended client, minus its lifecycle methods). */
export type TxClient = Omit<typeof prisma, '$extends' | '$transaction' | '$disconnect' | '$connect' | '$on' | '$use'>

export class WalletError extends Error {
  constructor(message: string, public shortCents = 0) { super(message) }
}

export interface ChargeInput {
  userId: string
  /** Legacy: the total charged in dollars, tip included. Use cents + tipCents in new code. */
  amount?: number
  /** The purchase in US cents, tip not included. */
  cents?: number
  tip?: number
  tipCents?: number
  /** Ignored: ETA's fee comes from the vendor's rate (lib/ledger.ts). */
  fees?: number
  description: string
  bookingId?: string
  vendorId?: string | null
  staffId?: string | null
  billId?: string | null
  ticketId?: string | null
  requestKey?: string | null
  /** The currency the customer saw and the day's rate used (Spec 1: each payment records both). */
  currency?: 'USD' | 'JMD'
  rateMicro?: number | null
  /** What the points are for (Spec 1: every wallet purchase earns the same way). */
  earnReason?: 'payment' | 'booking' | 'ticket'
  /** The boost that applies (planBoosts, worked out before the transaction). */
  boosts?: BoostPlan | null
}

export async function payFromWallet(tx: TxClient, input: ChargeInput) {
  const tipCents = input.tipCents ?? Math.round((input.tip ?? 0) * 100)
  const totalCents = input.cents !== undefined ? input.cents + tipCents : Math.round((input.amount ?? 0) * 100)
  const purchaseCents = totalCents - tipCents
  if (totalCents <= 0 || purchaseCents < 0) throw new WalletError('Nothing to pay')
  await lockUser(tx, input.userId)
  const parts = await walletParts(tx, input.userId)
  if (parts.totalCents < totalCents) throw new WalletError('Not enough in your ETA Wallet', totalCents - parts.totalCents)
  const fromCredit = Math.min(Math.max(parts.creditCents, 0), totalCents)
  const fromCard = totalCents - fromCredit
  const feeBps = await feeBpsForVendor(tx, input.vendorId)
  const { feeCents, shareCents } = splitPurchase(purchaseCents, feeBps)
  const row = await tx.transaction.create({
    data: {
      userId: input.userId,
      amount: totalCents / 100,
      // Fees added on top for the buyer: none (ETA's fee comes out of the vendor's share: feeCents).
      fees: 0,
      tip: tipCents / 100,
      amountCents: purchaseCents,
      tipCents,
      feeCents,
      currency: input.currency ?? 'USD',
      rateMicro: input.rateMicro ?? null,
      requestKey: input.requestKey ?? null,
      description: input.description,
      rail: 'ETA Wallet',
      type: 'PAYMENT',
      status: 'COMPLETED',
      bookingId: input.bookingId,
      vendorId: input.vendorId ?? null,
      staffId: input.staffId ?? null,
      billId: input.billId ?? null,
      ticketId: input.ticketId ?? null,
    },
  })
  const until = await heldUntil()
  const lines: Line[] = [
    { account: ACC.wallet(input.userId), cents: -fromCard, kind: 'purchase', transactionId: row.id },
    { account: ACC.credit(input.userId), cents: -fromCredit, kind: 'purchase', transactionId: row.id },
    { account: ACC.fees, cents: feeCents, kind: 'fee', transactionId: row.id },
  ]
  if (input.vendorId) {
    lines.push({ account: ACC.vendor(input.vendorId), cents: shareCents, kind: 'share', availableAt: until, transactionId: row.id })
    lines.push({ account: ACC.vendor(input.vendorId), cents: tipCents, kind: 'tip', availableAt: until, transactionId: row.id })
  } else {
    lines.push({ account: ACC.sales, cents: shareCents + tipCents, kind: 'sale', transactionId: row.id })
  }
  await post(tx, lines)
  await syncWallet(tx, input.userId)
  // Points follow spending: card money only, tip and ETA credit excluded (Spec 1).
  const eligibleCents = Math.max(0, purchaseCents - fromCredit)
  const v = input.vendorId ? await tx.vendor.findUnique({ where: { id: input.vendorId }, select: { city: true } }) : null
  await earnForPurchase(tx, { userId: input.userId, transactionId: row.id, eligibleCents, reason: input.earnReason ?? 'payment', vendorId: input.vendorId ?? null, city: v?.city ?? null, boosts: input.boosts ?? null })
  // Bring Your Crew: the friend's first $10 of wallet spending (Spec 2).
  const { trackReferralSpend } = await import('@/lib/referrals')
  await trackReferralSpend(tx, input.userId, eligibleCents)
  return row
}

export interface RefundInput {
  userId: string
  cents: number
  description: string
  /** The payment being refunded; else the booking's payments (newest first). */
  paymentId?: string | null
  bookingId?: string | null
  vendorId?: string | null
  staffId?: string | null
}

/**
 * Puts money back in the customer's wallet, instantly (Spec 1 Refunds). The
 * vendor share, tip and ETA's fee come back in proportion; anything with no
 * payment behind it (older rows) is ETA's own money. One REFUND row per
 * payment it reverses; returns the first.
 */
export async function refundWallet(tx: TxClient, input: RefundInput) {
  const cents = Math.round(input.cents)
  if (cents <= 0) return null
  await lockUser(tx, input.userId)
  let payments: string[] = []
  if (input.paymentId) payments = [input.paymentId]
  else if (input.bookingId) {
    payments = (await tx.transaction.findMany({ where: { bookingId: input.bookingId, userId: input.userId, type: 'PAYMENT', status: 'COMPLETED' }, orderBy: { createdAt: 'desc' }, select: { id: true } })).map(p => p.id)
  }
  let left = cents
  let first: Awaited<ReturnType<typeof tx.transaction.create>> | null = null
  const make = (amountCents: number, refundOfId: string | null) => tx.transaction.create({
    data: { userId: input.userId, vendorId: input.vendorId ?? null, bookingId: input.bookingId ?? null, amount: amountCents / 100, amountCents, type: 'REFUND', status: 'COMPLETED', rail: 'ETA Wallet', description: input.description, staffId: input.staffId ?? null, refundOfId },
  })
  for (const p of payments) {
    if (left <= 0) break
    const parts = await paymentParts(tx, p)
    const take = Math.min(left, parts.cardCents + parts.creditCents)
    if (take <= 0) continue
    const row = await make(take, p)
    first ??= row
    await post(tx, await refundLines(tx, { id: p, userId: input.userId }, take, row.id))
    // A refund takes back the points that purchase earned, and can undo a Bring Your Crew qualification.
    await takeBackForRefund(tx, { paymentId: p, refundId: row.id })
    const paid = await tx.transaction.findUnique({ where: { id: p }, select: { amount: true, amountCents: true } })
    const paidCents = Math.round((paid?.amount ?? 0) * 100)
    const eligible = paidCents > 0 ? Math.floor((take * Math.max(0, Math.min(paid?.amountCents ?? paidCents, parts.cardCents))) / paidCents) : 0
    const { referralRefund } = await import('@/lib/referrals')
    await referralRefund(tx, input.userId, eligible)
    left -= take
  }
  if (left > 0) {
    const row = await make(left, payments[0] ?? null)
    first ??= row
    await post(tx, [
      { account: ACC.wallet(input.userId), cents: left, kind: 'refund', transactionId: row.id },
      { account: ACC.adjust, cents: -left, kind: 'refund', transactionId: row.id },
    ])
  }
  await syncWallet(tx, input.userId)
  return first
}

/** ETA credit (apology, promo): spent first, earns no points, never refunded to a card. */
export async function giveCredit(tx: TxClient, userId: string, cents: number, why: string) {
  if (cents <= 0) return
  await lockUser(tx, userId)
  const row = await tx.transaction.create({ data: { userId, amount: cents / 100, amountCents: cents, type: 'REWARD', status: 'COMPLETED', rail: 'ETA credit', description: why } })
  await post(tx, [
    { account: ACC.credit(userId), cents, kind: 'credit', transactionId: row.id },
    { account: ACC.adjust, cents: -cents, kind: 'credit', transactionId: row.id },
  ])
  await syncWallet(tx, userId)
}
