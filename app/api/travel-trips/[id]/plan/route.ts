// GET — the plan, day by day: bookings, tickets and rides in time order with
// code and QR (others' without price, as "Name: title"), ideas by likes,
// and travel. POST { vendorId | experienceId | eventId, day?, time?, note? }
// — add an idea (Add to trip).
import { NextResponse } from 'next/server'
import { requireUser } from '@/lib/auth-server'
import { dateOnly, hhmm, id, parseBody, text, z } from '@/lib/validate'
import * as T from '@/lib/trip'
import { tripFail } from '@/lib/trip-route'

export const dynamic = 'force-dynamic'
type P = { params: { id: string } }

export async function GET(request: Request, { params }: P) {
  const auth = await requireUser(request)
  if (!auth.ok) return auth.response
  try { return NextResponse.json(await T.plan(auth.user.id, params.id)) } catch (e) { return tripFail(e) }
}

export async function POST(request: Request, { params }: P) {
  const auth = await requireUser(request)
  if (!auth.ok) return auth.response
  const parsed = await parseBody(request, z.object({ vendorId: id.optional(), experienceId: id.optional(), eventId: id.optional(), day: dateOnly.optional(), time: hhmm.optional(), note: text(200).optional() }))
  if (!parsed.ok) return parsed.response
  try { return NextResponse.json(await T.addIdea(auth.user.id, params.id, parsed.data), { status: 201 }) } catch (e) { return tripFail(e) }
}
