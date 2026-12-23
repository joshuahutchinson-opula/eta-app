// POST { lat, lng } — share my live position with the crew (opt-in, members
// only, only during the trip's days). POST { stop: true } stops sharing
// and forgets the last position.
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireUser } from '@/lib/auth-server'
import { tripAccess } from '@/lib/trips'
import { setSharing, TripError, updateLocation } from '@/lib/trip'
import { lat, lng, parseBody, z } from '@/lib/validate'

export const dynamic = 'force-dynamic'

const schema = z.union([z.object({ lat, lng }), z.object({ stop: z.literal(true) })])

export async function POST(request: Request, { params }: { params: { slug: string } }) {
  const auth = await requireUser(request)
  if (!auth.ok) return auth.response
  const parsed = await parseBody(request, schema)
  if (!parsed.ok) return parsed.response
  try {
    const trip = await prisma.trip.findUnique({ where: { slug: params.slug } })
    if (!trip) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    const access = await tripAccess(trip, request)
    if (!access.member || access.member.userId !== auth.user.id) return NextResponse.json({ error: 'Join the crew to share your location' }, { status: 403 })
    // The one trip's rules (lib/trip.ts): during the trip's days only, crew only.
    if ('stop' in parsed.data) return NextResponse.json({ ok: true, ...(await setSharing(auth.user.id, trip.id, false)) })
    await setSharing(auth.user.id, trip.id, true)
    await updateLocation(auth.user.id, trip.id, parsed.data.lat, parsed.data.lng)
    return NextResponse.json({ ok: true, sharing: true })
  } catch (error) {
    if (error instanceof TripError) return NextResponse.json({ error: error.message, code: error.code }, { status: error.status })
    console.error('Error sharing location:', error)
    return NextResponse.json({ error: 'Something went wrong — try again' }, { status: 500 })
  }
}
