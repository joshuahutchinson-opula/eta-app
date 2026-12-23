// /api/travel-trips/join — a friend's trip invite link (/trips/join/<code>).
// GET  ?code= → a preview (town, dates, stay, who's going), no sign-in.
// POST { code, merge?, from? } (signed in) → joins it. With a trip of their own
//      on overlapping days: 409 OVERLAP, then merge: true (Join and merge:
//      their bookings move in) or nothing (Cancel). from = who shared the link.
import { NextResponse } from 'next/server'
import { requireUser } from '@/lib/auth-server'
import { invitePreview, joinTrip, TripError } from '@/lib/travel-trips'
import { parseBody, z } from '@/lib/validate'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const code = new URL(request.url).searchParams.get('code') ?? ''
  if (!/^[A-Za-z0-9]{6,16}$/.test(code)) return NextResponse.json({ error: 'That trip link doesn’t work any more' }, { status: 404 })
  const preview = await invitePreview(code).catch(() => null)
  return preview ? NextResponse.json(preview) : NextResponse.json({ error: 'That trip link doesn’t work any more' }, { status: 404 })
}

export async function POST(request: Request) {
  const auth = await requireUser(request, { verified: true, message: 'Log in to join the trip' })
  if (!auth.ok) return auth.response
  const parsed = await parseBody(request, z.object({ code: z.string().trim().min(6).max(16), merge: z.boolean().optional(), from: z.string().max(64).optional() }))
  if (!parsed.ok) return parsed.response
  try {
    return NextResponse.json({ trip: await joinTrip(auth.user.id, parsed.data.code, { merge: parsed.data.merge, inviterId: parsed.data.from ?? null }) })
  } catch (error) {
    if (error instanceof TripError) return NextResponse.json({ error: error.message, code: error.code, ...error.extra }, { status: error.status })
    console.error('Joining trip failed:', error)
    return NextResponse.json({ error: 'Something went wrong — try again' }, { status: 500 })
  }
}
