// POST — leave the trip (anyone, any time). Your own bookings stay yours and
// move to a trip of your own with the same dates (Spec 4).
import { NextResponse } from 'next/server'
import { requireUser } from '@/lib/auth-server'
import { parseBody, z } from '@/lib/validate'
import * as T from '@/lib/trip'
import { tripFail } from '@/lib/trip-route'

export const dynamic = 'force-dynamic'
type P = { params: { id: string } }

export async function POST(request: Request, { params }: P) {
  const auth = await requireUser(request)
  if (!auth.ok) return auth.response
  try { return NextResponse.json(await T.leaveTrip(auth.user.id, params.id)) } catch (e) { return tripFail(e) }
}
