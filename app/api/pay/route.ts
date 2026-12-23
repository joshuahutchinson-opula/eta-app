// POST { code, amount?, tip?, rail } (signed in) — Scan & Pay with the
// vendor's live QR code (Spec 1: a vendor can be paid only by scanning it).
// With a bill on the code the amount is the bill's; anything sent is ignored.
// The only rail is "ETA Wallet". Cash paid in person is outside ETA: it is
// never recorded and earns nothing. Behind PAYMENTS_LIVE: real money.
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { EARN } from '@/lib/earn-config'
import { earnBoosted, planBoosts } from '@/lib/points-ledger'
import { requireUser } from '@/lib/auth-server'
import { WalletError } from '@/lib/wallet-pay'
import { payWithCode } from '@/lib/biz-pay'
import { BookingError } from '@/lib/booking'
import { bizError } from '@/lib/biz-route'
import { sendReceipt } from '@/lib/booking-notify'
import { comingSoon, paymentsLive } from '@/lib/flags'
import { parseBody, z } from '@/lib/validate'
import { promptReview } from '@/lib/review-prompts'

export const dynamic = 'force-dynamic'

const WALLET_RAIL = 'ETA Wallet'

const schema = z.object({
  code: z.string().min(20).max(2000),
  amount: z.number().finite().positive().max(100000).optional(),
  tip: z.number().finite().min(0).max(100000).default(0),
  rail: z.string().trim().max(40)
})

export async function POST(request: Request) {
  const auth = await requireUser(request, { phone: true, notPaused: true, message: 'Log in to pay' })
  if (!auth.ok) return auth.response
  if (!paymentsLive()) return comingSoon()
  const parsed = await parseBody(request, schema)
  if (!parsed.ok) return parsed.response
  if (parsed.data.rail !== WALLET_RAIL) return comingSoon()
  const userId = auth.user.id
  try {
    const { tx, vendor, amount } = await payWithCode({ userId, code: parsed.data.code, amount: parsed.data.amount, tip: parsed.data.tip })
    const v = await prisma.vendor.findUniqueOrThrow({ where: { id: vendor.id }, select: { id: true, name: true, city: true, indoor: true } })
    const plan = await planBoosts(userId, v)
    // Settled from the wallet: EARN.payPerDollar per whole $1 (tip excluded).
    await prisma.$transaction(async db => {
      await earnBoosted(db, { userId, reason: 'payment', points: Math.floor(amount) * EARN.payPerDollar, sourceType: 'transaction', sourceId: tx.id, city: v.city ?? null, vendorId: v.id }, plan)
    })
    sendReceipt(tx.id).catch(err => console.error('Receipt failed:', err))
    await promptReview(userId, v.id, 'payment', tx.id).catch(err => console.error('Review prompt failed:', err))
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { points: true, lifetimePoints: true, walletBalance: true } })
    return NextResponse.json({ transactionId: tx.id, status: tx.status, vendor: { id: v.id, name: v.name }, amount, points: user?.points ?? null, lifetimePoints: user?.lifetimePoints ?? null, walletBalance: user?.walletBalance ?? null }, { status: 201 })
  } catch (error) {
    if (error instanceof WalletError) return NextResponse.json({ error: error.message, code: 'WALLET' }, { status: 402 })
    if (error instanceof BookingError) return NextResponse.json({ error: error.message, code: error.code, ...error.extra }, { status: error.status })
    try { return bizError(error) } catch { /* unknown */ }
    console.error('Payment failed:', error)
    return NextResponse.json({ error: 'Something went wrong — try again' }, { status: 500 })
  }
}
