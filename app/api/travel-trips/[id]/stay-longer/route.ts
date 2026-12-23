// POST { end } — "Still here? Extend your trip" / I'm staying longer.
// Alone: the trip gets longer. On a crew: you move to your own trip with the
// new end date and the others end as planned.
import { NextResponse } from 'next/server'
import { requireUser } from '@/lib/auth-server'
import { dateOnly, parseBody, z } from '@/lib/validate'
import * as T from '@/lib/trip'
import { tripFail } from '@/lib/trip-route'

export const dynamic = 'force-dynamic'
type P = { params: { id: string } }

export async function POST(request: Request, { params }: P) {
  const auth = await requireUser(request)
  if (!auth.ok) return auth.response
  const parsed = await parseBody(request, z.object({ end: dateOnly }))
  if (!parsed.ok) return parsed.response
  try { return NextResponse.json(await T.stayLonger(auth.user.id, params.id, parsed.data.end)) } catch (e) { return tripFail(e) }
}
