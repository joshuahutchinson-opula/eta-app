// POST { amountCents, requestKey } — top up the wallet by card (Spec 1):
// quick amounts or any amount from $10; at most $2,000 in the wallet and
// $2,000 of top-ups a day. Answers with WiPay's checkout link; the money shows
// only after WiPay confirms it. Behind PAYMENTS_LIVE.
import { NextResponse } from 'next/server'
import { requireUser } from '@/lib/auth-server'
import { comingSoon, paymentsLive } from '@/lib/flags'
import { parseBody, z } from '@/lib/validate'
import { startTopUp } from '@/lib/wallet'
import { walletFail } from '@/lib/wallet-route'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  const auth = await requireUser(request, { phone: true, notPaused: true, message: 'Log in to top up' })
  if (!auth.ok) return auth.response
  if (!paymentsLive()) return comingSoon()
  const parsed = await parseBody(request, z.object({ amountCents: z.number().int().positive().max(10_000_000), requestKey: z.string().trim().min(8).max(80) }))
  if (!parsed.ok) return parsed.response
  try {
    return NextResponse.json(await startTopUp(auth.user.id, parsed.data), { status: 201 })
  } catch (e) {
    return walletFail(e)
  }
}
