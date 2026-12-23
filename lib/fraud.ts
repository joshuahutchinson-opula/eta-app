// lib/fraud.ts — Spec 1 "Fraud and limits". Each signal raises a FraudAlert
// and pauses redeeming and giving (User.redeemPausedAt); the account can
// still pay and earn. An admin clears it (or keeps it paused, or closes it).
//
//   new_account_burst  under 14 days old: more than 5 payments in an hour, or US$1,500 in a day
//   round_amounts      the same customer paying the same vendor round amounts again and again
//   card_declines      three declined top-up cards in a row (top-ups also pause for 24 h)
//   chargeback         a disputed top-up
//   points_limit       more points than the per-payment or daily limit (lib/points-ledger.ts)
import { prisma } from '@/lib/prisma'
import { flagAccount } from '@/lib/points-ledger'
import { jmDay, jmDayStart } from '@/lib/jm-time'

export const FRAUD_RULES = {
  newAccountDays: 14,
  maxPaymentsPerHour: 5,
  maxNewAccountDayCents: 150_000,
  /** "Again and again": this many round-amount payments to one vendor within the window. */
  roundRepeats: 4,
  roundWindowDays: 7,
  /** A round amount: a whole multiple of US$10. */
  roundCents: 1000,
}

/** Checks the payment signals after a payment settles. Returns the kinds raised. */
export async function paymentSignals(userId: string, vendorId: string | null, now = new Date()): Promise<string[]> {
  const raised: string[] = []
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { createdAt: true } })
  if (!u) return raised
  if (now.getTime() - u.createdAt.getTime() < FRAUD_RULES.newAccountDays * 86_400_000) {
    const [hour, day] = await Promise.all([
      prisma.transaction.count({ where: { userId, type: 'PAYMENT', status: 'COMPLETED', createdAt: { gte: new Date(now.getTime() - 3600_000) } } }),
      prisma.transaction.aggregate({ where: { userId, type: 'PAYMENT', status: 'COMPLETED', createdAt: { gte: jmDayStart(jmDay(now)) } }, _sum: { amount: true } }),
    ])
    const dayCents = Math.round((day._sum.amount ?? 0) * 100)
    if (hour > FRAUD_RULES.maxPaymentsPerHour || dayCents >= FRAUD_RULES.maxNewAccountDayCents) {
      await flagAccount(prisma, userId, 'new_account_burst', { paymentsLastHour: hour, todayCents: dayCents })
      raised.push('new_account_burst')
    }
  }
  if (vendorId) {
    const recent = await prisma.transaction.findMany({ where: { userId, vendorId, type: 'PAYMENT', status: 'COMPLETED', createdAt: { gte: new Date(now.getTime() - FRAUD_RULES.roundWindowDays * 86_400_000) } }, select: { amountCents: true, amount: true } })
    const round = recent.filter(t => { const c = t.amountCents ?? Math.round(t.amount * 100); return c > 0 && c % FRAUD_RULES.roundCents === 0 })
    if (round.length >= FRAUD_RULES.roundRepeats) {
      // Both the customer and the vendor are shown to the admin.
      await flagAccount(prisma, userId, 'round_amounts', { vendorId, payments: round.length })
      raised.push('round_amounts')
    }
  }
  return raised
}

/** An admin clears the account: redeeming and giving work again; its open alerts are closed. */
export async function clearAccount(userId: string) {
  await prisma.$transaction([
    prisma.user.update({ where: { id: userId }, data: { redeemPausedAt: null, redeemPausedReason: null } }),
    prisma.fraudAlert.updateMany({ where: { userId, resolvedAt: null }, data: { resolvedAt: new Date() } }),
  ])
  // Bring Your Crew bonuses that waited on this account (Spec 2) are paid now.
  const { releasePausedReferrals } = await import('@/lib/referrals')
  await releasePausedReferrals(userId)
}
