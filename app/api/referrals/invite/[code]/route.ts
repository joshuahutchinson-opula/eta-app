// GET /api/referrals/invite/JORDAN-9D5R — the invite landing page's data
// (Spec 2): "Jordan invited you: get 200 bonus points". Public.
import { NextResponse } from 'next/server'
import { inviteInfo } from '@/lib/referrals'

export const dynamic = 'force-dynamic'

export async function GET(_request: Request, { params }: { params: { code: string } }) {
  try {
    const info = await inviteInfo(params.code)
    if (!info) return NextResponse.json({ error: 'We can’t find that code' }, { status: 404 })
    return NextResponse.json(info)
  } catch (error) {
    console.error('Error reading invite:', error)
    return NextResponse.json({ error: 'Something went wrong — try again' }, { status: 500 })
  }
}
