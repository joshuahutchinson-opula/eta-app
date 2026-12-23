// POST — book a smart package: one booking per bookable stop, each vendor
// paid their own part; all or nothing. It lands on the trip's plan as one group.
import { NextResponse } from 'next/server'
import { requireUser } from '@/lib/auth-server'
import { bookPackage } from '@/lib/packages'
import { tripFail } from '@/lib/trip-route'
import { parseBody } from '@/lib/validate'
import type { CityCode } from '@/lib/regions'
import { bookSchema } from './schema'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  const auth = await requireUser(request, { verified: true, message: 'Log in to book' })
  if (!auth.ok) return auth.response
  const parsed = await parseBody(request, bookSchema)
  if (!parsed.ok) return parsed.response
  try {
    const r = await bookPackage(auth.user.id, { ...parsed.data, city: parsed.data.city as CityCode })
    return NextResponse.json({ packageId: r.package.id, tripId: r.package.tripId, bookings: r.bookings.map(b => ({ id: b.id, status: b.status, time: b.time, code: b.code, priceCents: b.priceCents })) }, { status: 201 })
  } catch (error) {
    return tripFail(error)
  }
}
