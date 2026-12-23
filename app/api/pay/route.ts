// POST { code, amountCents | amount, tipCents | tip, currency?, requestKey?, rail } (signed in)
// Scan & Pay with the vendor's live QR code (Spec 1: a vendor can be paid
// only by scanning it). With a bill on the code the amount is the bill's.
// Amounts are typed in the currency the guest sees (USD or JMD, converted at
// the day's rate). The wallet is checked and charged in one step; the same
// requestKey never pays twice. A short wallet answers 402 WALLET_SHORT with
// the shortfall, for "Top up $X and pay" (POST /api/pay/topup).
// The only rail is "ETA Wallet". Cash paid in person is outside ETA: it is
// never recorded and earns nothing. Behind PAYMENTS_LIVE: real money.
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireUser } from '@/lib/auth-server'
import { WalletError } from '@/lib/wallet-pay'
import { payWithCode } from '@/lib/biz-pay'
import { BookingError } from '@/lib/booking'
import { bizError } from '@/lib/biz-route'
import { afterVendorPayment } from '@/lib/pay-after'
import { comingSoon, paymentsLive } from '@/lib/flags'
import { parseBody, z } from '@/lib/validate'

export const dynamic = 'force-dynamic'

const WALLET_RAIL = 'ETA Wallet'

const paySchema = z.object({
  code: z.string().min(20).max(2000),
  amountCents: z.number().int().positive().max(100_000_000).optional(),
  tipCents: z.number().int().min(0).max(100_000_000).optional(),
  amount: z.number().finite().positive().max(1_000_000).optional(),
  tip: z.number().finite().min(0).max(1_000_000).default(0),
  currency: z.enum(['USD', 'JMD']).default('USD'),
  requestKey: z.string().trim().min(8).max(80).optional(),
  rail: z.string().trim().max(40).default(WALLET_RAIL),
})

export async function POST(request: Request) {
  const auth = await requireUser(request, { phone: true, notPaused: true, message: 'Log in to pay' })
  if (!auth.ok) return auth.response
  if (!paymentsLive()) return comingSoon()
  const parsed = await parseBody(request, paySchema)
  if (!parsed.ok) return parsed.response
  if (parsed.data.rail !== WALLET_RAIL) return comingSoon()
  const userId = auth.user.id
  const d = parsed.data
  try {
    const { tx, vendor, amount, repeated } = await payWithCode({
      userId, code: d.code, currency: d.currency, requestKey: d.requestKey ?? null,
      amountCents: d.amountCents ?? (d.amount !== undefined ? Math.round(d.amount * 100) : undefined),
      tipCents: d.tipCents ?? Math.round(d.tip * 100),
    })
    if (!repeated) {
      await afterVendorPayment(tx.id)
    }
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { points: true, lifetimePoints: true, walletBalance: true } })
    return NextResponse.json({ transactionId: tx.id, status: tx.status, repeated, vendor: { id: vendor.id, name: vendor.name }, amount, amountCents: tx.amountCents, tipCents: tx.tipCents, currency: tx.currency, points: user?.points ?? null, lifetimePoints: user?.lifetimePoints ?? null, walletBalance: user?.walletBalance ?? null }, { status: repeated ? 200 : 201 })
  } catch (error) {
    if (error instanceof WalletError) {
      return NextResponse.json({ error: error.message, code: error.shortCents > 0 ? 'WALLET_SHORT' : 'WALLET', shortCents: error.shortCents }, { status: 402 })
    }
    if (error instanceof BookingError) return NextResponse.json({ error: error.message, code: error.code, ...error.extra }, { status: error.status })
    try { return bizError(error) } catch { /* unknown */ }
    console.error('Payment failed:', error)
    return NextResponse.json({ error: 'Something went wrong — try again' }, { status: 500 })
  }
}
