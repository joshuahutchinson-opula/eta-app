// GET — the Wallet screen (Spec 1): balance (card money and ETA credit),
// money held back, Keep my balance, limits, the latest refund ("Refund sent"
// with its date) and top-ups still waiting. Works with payments off too: the
// app shows "Coming soon" on the buttons (paymentsLive in the answer).
import { NextResponse } from 'next/server'
import { requireUser } from '@/lib/auth-server'
import { paymentsLive } from '@/lib/flags'
import { walletView } from '@/lib/wallet'
import { topUpFeeCents } from '@/lib/wallet'
import { settings } from '@/lib/settings'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const auth = await requireUser(request)
  if (!auth.ok) return auth.response
  const [view, fees] = await Promise.all([walletView(auth.user.id), settings('fees')])
  const quickFees = await Promise.all(view.limits.quickTopUpCents.map(c => topUpFeeCents(c)))
  return NextResponse.json({ ...view, paymentsLive: paymentsLive(), cardProcessing: { label: fees.topUpFeeLabel, bps: fees.topUpFeePaidBy === 'customer' ? fees.topUpFeeBps : 0, quick: view.limits.quickTopUpCents.map((c, i) => ({ amountCents: c, feeCents: quickFees[i] })) } })
}
