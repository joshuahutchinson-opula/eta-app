// POST { vendorId, amount, tip?, rail } (signed in) — Scan & Pay.
// Payments aren't live yet, so only two rails are accepted:
//   "ETA Wallet" takes it from the wallet balance and is the only rail that
//                records a COMPLETED payment — and the only one that earns
//                points (1 per dollar, tip excluded).
//   "Cash"       records what was paid in person (status PENDING, never
//                settled by ETA) and earns nothing.
// Every other rail (Lynk, Stripe, JAM-DEX, Auto…) is refused: "Coming soon".
// A vendor is required for every payment.
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { EARN } from '@/lib/earn-config'
import { earnBoosted, planBoosts } from '@/lib/points-ledger'
import { requireUser } from '@/lib/auth-server'
import { payFromWallet, WalletError } from '@/lib/wallet-pay'
import { sendReceipt } from '@/lib/booking-notify'
import { comingSoon } from '@/lib/flags'
import { id, parseBody, z } from '@/lib/validate'
import { promptReview } from '@/lib/review-prompts'

export const dynamic = 'force-dynamic'

const WALLET_RAIL = 'ETA Wallet'
const CASH_RAIL = 'Cash'

const schema = z.object({
  vendorId: id,
  amount: z.number().finite().positive().max(100000),
  tip: z.number().finite().min(0).max(100000).default(0),
  rail: z.string().trim().max(40)
})

const cents = (n: number) => Math.round(n * 100) / 100

export async function POST(request: Request) {
  const auth = await requireUser(request, { message: 'Log in to pay' })
  if (!auth.ok) return auth.response
  const parsed = await parseBody(request, schema)
  if (!parsed.ok) return parsed.response
  const rail = parsed.data.rail
  const isWallet = rail === WALLET_RAIL
  const isCash = rail.toLowerCase() === CASH_RAIL.toLowerCase()
  if (!isWallet && !isCash) return comingSoon()
  const userId = auth.user.id
  const amount = cents(parsed.data.amount)
  const tip = cents(parsed.data.tip)
  const total = cents(amount + tip)
  try {
    const vendor = await prisma.vendor.findUnique({ where: { id: parsed.data.vendorId }, select: { id: true, name: true, city: true, indoor: true } })
    if (!vendor) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    const plan = isWallet ? await planBoosts(userId, vendor) : null
    const tx = await prisma.$transaction(async db => {
      if (isCash) {
        return db.transaction.create({ data: { userId, vendorId: vendor.id, amount: total, tip, rail: CASH_RAIL, description: vendor.name, type: 'PAYMENT', status: 'PENDING' } })
      }
      const row = await payFromWallet(db, { userId, amount: total, tip, description: vendor.name, vendorId: vendor.id })
      // Settled from the wallet: EARN.payPerDollar per whole $1 (tip excluded).
      await earnBoosted(db, { userId, reason: 'payment', points: Math.floor(amount) * EARN.payPerDollar, sourceType: 'transaction', sourceId: row.id, city: vendor.city ?? null, vendorId: vendor.id }, plan!)
      return row
    })
    if (isWallet) sendReceipt(tx.id).catch(err => console.error('Receipt failed:', err))
    await promptReview(userId, vendor.id, 'payment', tx.id).catch(err => console.error('Review prompt failed:', err))
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { points: true, lifetimePoints: true, walletBalance: true } })
    return NextResponse.json({ transactionId: tx.id, status: tx.status, points: user?.points ?? null, lifetimePoints: user?.lifetimePoints ?? null, walletBalance: user?.walletBalance ?? null }, { status: 201 })
  } catch (error) {
    if (error instanceof WalletError) return NextResponse.json({ error: error.message, code: 'WALLET' }, { status: 402 })
    console.error('Payment failed:', error)
    return NextResponse.json({ error: 'Something went wrong — try again' }, { status: 500 })
  }
}
