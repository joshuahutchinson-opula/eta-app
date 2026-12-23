// lib/ledger.ts — the money ledger (Spec 1 "Every balance is the sum of its
// records"). Money moves only by writing MoneyLine rows that add up to zero;
// nothing is edited in place. User.walletBalance (dollars) and
// User.creditCents are caches, reset to the exact sum of the lines inside the
// same transaction, after the user's row is locked by the conditional update.
//
// Accounts:
//   wallet:<userId>   card money in the wallet (can go back to the card)
//   credit:<userId>   ETA credit (apology, promo): spent first, never refunded to a card
//   vendor:<vendorId> the vendor's balance; sales are Held until availableAt
//   eta:fees          ETA's fee on each purchase
//   eta:sales         purchases with no vendor (ETA's own)
//   eta:wipay         money in from and out to cards through WiPay
//   eta:payouts       bank transfers to vendors
//   eta:adjust        ETA's own money: older refunds, chargeback losses, credits given
import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import type { TxClient } from '@/lib/wallet-pay'
import { allocate, bps } from '@/lib/money'
import { settings } from '@/lib/settings'

export const ACC = {
  wallet: (userId: string) => `wallet:${userId}`,
  credit: (userId: string) => `credit:${userId}`,
  vendor: (vendorId: string) => `vendor:${vendorId}`,
  fees: 'eta:fees',
  sales: 'eta:sales',
  wipay: 'eta:wipay',
  payouts: 'eta:payouts',
  adjust: 'eta:adjust',
} as const

export class LedgerError extends Error {}

export interface Line { account: string; cents: number; kind: string; availableAt?: Date | null; transactionId?: string | null; topUpId?: string | null; payoutId?: string | null }

/** Writes lines that must add up to zero. */
export async function post(db: TxClient, lines: Line[]): Promise<void> {
  const rows = lines.filter(l => l.cents !== 0)
  if (rows.some(l => !Number.isInteger(l.cents))) throw new LedgerError('Ledger lines are whole cents')
  const sum = rows.reduce((s, l) => s + l.cents, 0)
  if (sum !== 0) throw new LedgerError(`Ledger lines must add up to zero (off by ${sum})`)
  if (rows.length) await db.moneyLine.createMany({ data: rows.map(l => ({ account: l.account, cents: l.cents, kind: l.kind, availableAt: l.availableAt ?? null, transactionId: l.transactionId ?? null, topUpId: l.topUpId ?? null, payoutId: l.payoutId ?? null })) })
}

export async function accountCents(db: TxClient | typeof prisma, account: string, where: Prisma.MoneyLineWhereInput = {}): Promise<number> {
  const agg = await db.moneyLine.aggregate({ where: { account, ...where }, _sum: { cents: true } })
  return agg._sum.cents ?? 0
}

/** Card money and credit in a wallet, from the ledger. */
export async function walletParts(db: TxClient | typeof prisma, userId: string): Promise<{ cardCents: number; creditCents: number; totalCents: number }> {
  const [cardCents, creditCents] = await Promise.all([accountCents(db, ACC.wallet(userId)), accountCents(db, ACC.credit(userId))])
  return { cardCents, creditCents, totalCents: cardCents + creditCents }
}

/** Resets the cached balances to the sum of the lines. */
export async function syncWallet(db: TxClient, userId: string): Promise<number> {
  const p = await walletParts(db, userId)
  await db.user.update({ where: { id: userId }, data: { walletBalance: p.totalCents / 100, creditCents: p.creditCents } })
  return p.totalCents
}

/** Locks the user's row for the rest of the transaction (two money moves on one wallet run one after the other). */
export async function lockUser(db: TxClient, userId: string): Promise<void> {
  await db.$queryRaw`SELECT id FROM "User" WHERE id = ${userId} FOR UPDATE`
}

/** ETA's fee for a vendor: its own rate, else 0% for transport, else the standard rate (Spec 1 Decision 2). */
export async function feeBpsForVendor(db: TxClient | typeof prisma, vendorId: string | null | undefined): Promise<number> {
  const f = await settings('fees')
  if (!vendorId) return 0
  const v = await db.vendor.findUnique({ where: { id: vendorId }, select: { feeBps: true, isTransport: true, category: true } })
  if (!v) return f.etaFeeBps
  if (v.feeBps !== null && v.feeBps !== undefined) return v.feeBps
  return v.isTransport || (v.category as string) === 'TRANSPORT' ? f.transportFeeBps : f.etaFeeBps
}

export interface SplitParts { feeCents: number; shareCents: number }
/** A purchase split into ETA's fee and the vendor's share, adding up to the cent. */
export function splitPurchase(cents: number, feeBps: number): SplitParts {
  const feeCents = bps(cents, feeBps)
  return { feeCents, shareCents: cents - feeCents }
}

export async function heldUntil(from = new Date()): Promise<Date> {
  const p = await settings('payouts')
  return new Date(from.getTime() + p.holdDays * 86_400_000)
}

/** The lines a payment wrote, net of any refunds so far, by part. */
export async function paymentParts(db: TxClient | typeof prisma, paymentId: string) {
  const refunds = await db.transaction.findMany({ where: { refundOfId: paymentId, type: 'REFUND' }, select: { id: true } })
  const lines = await db.moneyLine.findMany({ where: { transactionId: { in: [paymentId, ...refunds.map(r => r.id)] } } })
  const sum = (f: (l: (typeof lines)[number]) => boolean) => lines.filter(f).reduce((s, l) => s + l.cents, 0)
  const vendorAccount = lines.find(l => l.account.startsWith('vendor:'))?.account ?? null
  return {
    vendorAccount,
    feeCents: sum(l => l.account === ACC.fees),
    saleCents: sum(l => l.account === ACC.sales),
    shareCents: sum(l => l.account.startsWith('vendor:') && (l.kind === 'share' || l.kind === 'refund_share')),
    tipCents: sum(l => l.account.startsWith('vendor:') && (l.kind === 'tip' || l.kind === 'refund_tip')),
    // What the customer paid from card money and from credit (positive numbers).
    cardCents: -sum(l => l.account.startsWith('wallet:')),
    creditCents: -sum(l => l.account.startsWith('credit:')),
  }
}

/**
 * The lines that undo part of a payment: the customer's wallet gets `cents`
 * back (credit first back to credit, in proportion), and the fee, vendor
 * share and tip come back in proportion to what's left of each. ETA earns
 * nothing on a refunded sale.
 */
export async function refundLines(db: TxClient, payment: { id: string; userId: string }, cents: number, refundId: string): Promise<Line[]> {
  const p = await paymentParts(db, payment.id)
  const left = p.cardCents + p.creditCents
  if (cents > left) throw new LedgerError(`Only ${left} cents of this payment are left to refund`)
  const [toCard, toCredit] = allocate(cents, p.cardCents + p.creditCents > 0 ? [p.cardCents, p.creditCents] : [1, 0])
  const [fee, share, tip, sale] = allocate(cents, [p.feeCents, p.shareCents, p.tipCents, p.saleCents].map(x => Math.max(0, x)).some(x => x > 0) ? [p.feeCents, p.shareCents, p.tipCents, p.saleCents].map(x => Math.max(0, x)) : [0, 0, 0, 1])
  const lines: Line[] = [
    { account: ACC.wallet(payment.userId), cents: toCard, kind: 'refund', transactionId: refundId },
    { account: ACC.credit(payment.userId), cents: toCredit, kind: 'refund', transactionId: refundId },
    { account: ACC.fees, cents: -fee, kind: 'refund_fee', transactionId: refundId },
    { account: ACC.sales, cents: -sale, kind: 'refund', transactionId: refundId },
  ]
  if (p.vendorAccount) {
    // Spec 7: a refund comes out of the vendor's money still waiting first
    // (each part dated like the waiting money it reduces), then out of the
    // next payout (available now).
    const waiting = await waitingByDate(db, p.vendorAccount)
    for (const [kind, cents] of [['refund_share', share], ['refund_tip', tip]] as const) {
      let left = cents
      for (const w of waiting) {
        if (left <= 0) break
        const take = Math.min(left, w.cents)
        if (take <= 0) continue
        lines.push({ account: p.vendorAccount, cents: -take, kind, availableAt: w.at, transactionId: refundId })
        w.cents -= take
        left -= take
      }
      if (left > 0) lines.push({ account: p.vendorAccount, cents: -left, kind, transactionId: refundId })
    }
  } else if (share + tip) {
    lines.push({ account: ACC.sales, cents: -(share + tip), kind: 'refund', transactionId: refundId })
  }
  return lines
}

/** A vendor's money still waiting out its days, by the date it becomes available (soonest first). */
async function waitingByDate(db: TxClient, account: string, now = new Date()) {
  const rows = await db.moneyLine.groupBy({ by: ['availableAt'], where: { account, availableAt: { gt: now } }, _sum: { cents: true }, orderBy: { availableAt: 'asc' } })
  return rows.filter(r => r.availableAt && (r._sum.cents ?? 0) > 0).map(r => ({ at: r.availableAt as Date, cents: r._sum.cents ?? 0 }))
}

/** Every account's balance is the sum of its lines, and all lines add up to zero (for checks and tests). */
export async function ledgerAddsUp(): Promise<{ ok: boolean; total: number; walletsOff: string[] }> {
  const total = (await prisma.moneyLine.aggregate({ _sum: { cents: true } }))._sum.cents ?? 0
  const users = await prisma.user.findMany({ select: { id: true, walletBalance: true, creditCents: true } })
  const sums = await prisma.moneyLine.groupBy({ by: ['account'], where: { OR: [{ account: { startsWith: 'wallet:' } }, { account: { startsWith: 'credit:' } }] }, _sum: { cents: true } })
  const by = new Map(sums.map(s => [s.account, s._sum.cents ?? 0]))
  const walletsOff = users.filter(u => {
    const card = by.get(ACC.wallet(u.id)) ?? 0
    const credit = by.get(ACC.credit(u.id)) ?? 0
    return Math.round(u.walletBalance * 100) !== card + credit || u.creditCents !== credit
  }).map(u => u.id)
  return { ok: total === 0 && walletsOff.length === 0, total, walletsOff }
}
