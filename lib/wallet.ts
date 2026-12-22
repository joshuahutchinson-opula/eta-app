// lib/wallet.ts — the ETA Wallet's public operations used outside payments
// (Spec 1): the balance, and sending it back to the card(s) it came from.
// Stage 7 moves the internals onto the money ledger (lib/ledger.ts); callers
// keep these signatures.
import { prisma } from '@/lib/prisma'

/** The balance in cents. */
export async function walletBalanceCents(userId: string): Promise<number> {
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { walletBalance: true } })
  return Math.round((u?.walletBalance ?? 0) * 100)
}

export interface RefundResult { refundedCents: number; heldCents: number; status: 'SENT' | 'NOTHING' | 'HELD' }

/**
 * Refunds the whole balance to the card(s) it came from (Refund my balance,
 * trip end, closing the account). A paused account's refund waits for the
 * fraud review (Spec 6). Records one REFUND row; the card refund itself goes
 * out through WiPay.
 */
export async function refundWalletBalance(userId: string, reason: 'requested' | 'trip_end' | 'trip_cancelled' | 'account_closed'): Promise<RefundResult> {
  return prisma.$transaction(async tx => {
    const u = await tx.user.findUnique({ where: { id: userId }, select: { walletBalance: true, pausedAt: true } })
    const cents = Math.round((u?.walletBalance ?? 0) * 100)
    if (cents <= 0) return { refundedCents: 0, heldCents: 0, status: 'NOTHING' as const }
    if (u?.pausedAt) return { refundedCents: 0, heldCents: cents, status: 'HELD' as const }
    // Conditional update: two refunds racing can't both send the balance.
    const done = await tx.user.updateMany({ where: { id: userId, walletBalance: u!.walletBalance }, data: { walletBalance: 0 } })
    if (!done.count) return { refundedCents: 0, heldCents: 0, status: 'NOTHING' as const }
    // WIPAY: send the card refund (newest top-up first, never more than each top-up) — Stage 7.
    await tx.transaction.create({ data: { userId, amount: cents / 100, type: 'REFUND', status: 'PENDING', rail: 'card', description: `Wallet refund (${reason.replace('_', ' ')})` } })
    return { refundedCents: cents, heldCents: 0, status: 'SENT' as const }
  })
}
