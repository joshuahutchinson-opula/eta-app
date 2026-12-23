// lib/pay-after.ts — what happens after a Scan & Pay payment settles, however
// it was paid (straight from the wallet, or by "Top up $X and pay"): the
// points, the receipt and the review prompt. Runs once per payment.
import { prisma } from '@/lib/prisma'
import { EARN } from '@/lib/earn-config'
import { earnBoosted, planBoosts } from '@/lib/points-ledger'
import { sendReceipt } from '@/lib/booking-notify'
import { promptReview } from '@/lib/review-prompts'

export async function afterVendorPayment(txId: string) {
  const tx = await prisma.transaction.findUnique({ where: { id: txId } })
  if (!tx?.vendorId || tx.type !== 'PAYMENT') return
  const v = await prisma.vendor.findUniqueOrThrow({ where: { id: tx.vendorId }, select: { id: true, city: true, indoor: true } })
  const plan = await planBoosts(tx.userId, v)
  const cents = tx.amountCents ?? Math.round((tx.amount - tx.tip) * 100)
  // Points on the amount paid, tip excluded; the ledger's unique source makes this once per payment.
  await prisma.$transaction(async db => {
    await earnBoosted(db, { userId: tx.userId, reason: 'payment', points: Math.floor((cents * EARN.payPerDollar) / 100), sourceType: 'transaction', sourceId: tx.id, city: v.city ?? null, vendorId: v.id }, plan)
  })
  sendReceipt(tx.id).catch(err => console.error('Receipt failed:', err))
  await promptReview(tx.userId, v.id, 'payment', tx.id).catch(err => console.error('Review prompt failed:', err))
}
