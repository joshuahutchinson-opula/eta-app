// POST — Refund my balance (Spec 1): the whole wallet back to the card(s)
// it came from, straight away. Needs Face ID / passcode (X-Step-Up:
// refund_balance) and a verified phone. Behind PAYMENTS_LIVE.
import { NextResponse } from 'next/server'
import { requireUser } from '@/lib/auth-server'
import { requireStepUp } from '@/lib/step-up'
import { comingSoon, paymentsLive } from '@/lib/flags'
import { refundWalletBalance } from '@/lib/wallet'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  const auth = await requireUser(request, { phone: true })
  if (!auth.ok) return auth.response
  const step = requireStepUp(request, auth.user.id, 'refund_balance')
  if (step) return step
  if (!paymentsLive()) return comingSoon()
  return NextResponse.json(await refundWalletBalance(auth.user.id, 'requested'))
}
