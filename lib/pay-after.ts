// lib/pay-after.ts — what happens after a Scan & Pay payment settles, however
// it was paid (straight from the wallet, or by "Top up $X and pay"): the
// points, the receipt and the review prompt. Runs once per payment.
import { prisma } from '@/lib/prisma'
import { sendReceipt } from '@/lib/booking-notify'
import { promptReview } from '@/lib/review-prompts'

export async function afterVendorPayment(txId: string) {
  const tx = await prisma.transaction.findUnique({ where: { id: txId } })
  if (!tx?.vendorId || tx.type !== 'PAYMENT') return
  const v = { id: tx.vendorId }
  // Points were credited with the payment itself (payFromWallet). Fraud signals and Bring Your Crew notices now.
  const { paymentSignals } = await import('@/lib/fraud')
  await paymentSignals(tx.userId, v.id).catch(err => console.error('Fraud check failed:', err))
  const { notifyReferralFor } = await import('@/lib/referrals')
  await notifyReferralFor(tx.userId).catch(err => console.error('Referral notice failed:', err))
  sendReceipt(tx.id).catch(err => console.error('Receipt failed:', err))
  await promptReview(tx.userId, v.id, 'payment', tx.id).catch(err => console.error('Review prompt failed:', err))
}
