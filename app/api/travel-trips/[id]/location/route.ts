// Location sharing (Spec 4): off by default, per person, seen only by the
// trip's crew, during the trip's days only.
// GET → the crew members sharing now. PUT { sharing?, lat?, lng? }.
import { NextResponse } from 'next/server'
import { requireUser } from '@/lib/auth-server'
import { lat, lng, parseBody, z } from '@/lib/validate'
import * as T from '@/lib/trip'
import { tripFail } from '@/lib/trip-route'

export const dynamic = 'force-dynamic'
type P = { params: { id: string } }

export async function GET(request: Request, { params }: P) {
  const auth = await requireUser(request)
  if (!auth.ok) return auth.response
  try { return NextResponse.json({ crew: await T.crewLocations(auth.user.id, params.id) }) } catch (e) { return tripFail(e) }
}

export async function PUT(request: Request, { params }: P) {
  const auth = await requireUser(request)
  if (!auth.ok) return auth.response
  const parsed = await parseBody(request, z.object({ sharing: z.boolean().optional(), lat: lat.optional(), lng: lng.optional() }))
  if (!parsed.ok) return parsed.response
  try {
    const out: Record<string, unknown> = {}
    if (parsed.data.sharing !== undefined) Object.assign(out, await T.setSharing(auth.user.id, params.id, parsed.data.sharing))
    if (parsed.data.lat !== undefined && parsed.data.lng !== undefined) Object.assign(out, await T.updateLocation(auth.user.id, params.id, parsed.data.lat, parsed.data.lng))
    return NextResponse.json(out)
  } catch (e) { return tripFail(e) }
}
