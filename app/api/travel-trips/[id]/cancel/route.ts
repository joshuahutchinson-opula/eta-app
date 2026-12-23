// GET — what cancelling would do: every booking, each person's refund under
// each rule, and the total. POST { confirm: true } — the organiser cancels the
// trip: all bookings by rule, every wallet refunded, once (Spec 4).
import { NextResponse } from 'next/server'
import { requireUser } from '@/lib/auth-server'
import { parseBody, z } from '@/lib/validate'
import * as T from '@/lib/trip'
import { tripFail } from '@/lib/trip-route'

export const dynamic = 'force-dynamic'
type P = { params: { id: string } }

export async function GET(request: Request, { params }: P) {
  const auth = await requireUser(request)
  if (!auth.ok) return auth.response
  try { return NextResponse.json(await T.cancelTrip(auth.user.id, params.id, { confirm: false })) } catch (e) { return tripFail(e) }
}

export async function POST(request: Request, { params }: P) {
  const auth = await requireUser(request)
  if (!auth.ok) return auth.response
  const parsed = await parseBody(request, z.object({ confirm: z.literal(true) }))
  if (!parsed.ok) return parsed.response
  try { return NextResponse.json(await T.cancelTrip(auth.user.id, params.id, { confirm: true })) } catch (e) { return tripFail(e) }
}
