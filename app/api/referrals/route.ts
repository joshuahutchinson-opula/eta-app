import { NextResponse } from 'next/server'
import { applyReferralCode, getReferralSummary } from '@/lib/referrals'
import { parseBody, z } from '@/lib/validate'
import { requireUser } from '@/lib/auth-server'

export const dynamic = 'force-dynamic'

// GET — the signed-in user's code (created on first request) and who they've invited.
export async function GET(request: Request) {
  const auth = await requireUser(request, { phone: true })
  if (!auth.ok) return auth.response
  try {
    const summary = await getReferralSummary(auth.user.id)
    if (!summary.code) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    return NextResponse.json(summary)
  } catch (error) {
    console.error('Error fetching referrals:', error)
    return NextResponse.json({ error: 'Something went wrong — try again' }, { status: 500 })
  }
}

// POST { code } — add a Bring Your Crew code in Profile: within 7 days of
// signing up and before any spending (Spec 2). The first code applied wins.
export async function POST(request: Request) {
  const auth = await requireUser(request)
  if (!auth.ok) return auth.response
  const parsed = await parseBody(request, z.object({ code: z.string().trim().min(2).max(32) }))
  if (!parsed.ok) return parsed.response
  try {
    const r = await applyReferralCode(auth.user.id, parsed.data.code)
    if (!r.ok) return NextResponse.json({ error: r.reason }, { status: r.reason === 'We can’t find that code' ? 404 : 409 })
    return NextResponse.json(r)
  } catch (error) {
    console.error('Error adding referral code:', error)
    return NextResponse.json({ error: 'Something went wrong — try again' }, { status: 500 })
  }
}
