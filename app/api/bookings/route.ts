import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireUser } from '@/lib/auth-server'
import { dateOnly, hhmm, id, parseBody, text, z } from '@/lib/validate'
import { book, BookingError, bookingView, tripCovering } from '@/lib/booking'

export const dynamic = 'force-dynamic'

// GET — the signed-in caller's bookings only, with what My Bookings needs:
// the trip behind it and its receipts.
export async function GET(request: Request) {
  const auth = await requireUser(request, { message: 'Log in to see your bookings' })
  if (!auth.ok) return auth.response
  try {
    const bookings = await prisma.booking.findMany({
      // Tables are listed by /api/reservations; crew bookings someone made for them are here too.
      where: { kind: { not: 'TABLE' }, OR: [{ userId: auth.user.id }, { guests: { some: { userId: auth.user.id } } }] },
      orderBy: { date: 'asc' },
      include: {
        experience: { select: { id: true, name: true, imageUrl: true, meetingPoint: true, meetingLat: true, meetingLng: true, city: true, cancellationTier: true, startTimes: true, capacityPerSlot: true, maxPartySize: true } },
        vendor: { select: { id: true, name: true, images: true, neighborhood: true, lat: true, lng: true } },
        accommodation: { select: { id: true, name: true, media: true, city: true, lat: true, lng: true } },
        trip: { select: { slug: true, status: true, name: true } },
        bookable: { select: { id: true, name: true, kind: true } },
        guests: { select: { userId: true } },
        transactions: { select: { id: true, amount: true, status: true, type: true, createdAt: true }, orderBy: { createdAt: 'asc' } }
      }
    })
    return NextResponse.json(bookings.map(b => ({ ...b, view: bookingView(b) })))
  } catch (error) {
    console.error('Error fetching bookings:', error)
    return NextResponse.json({ error: 'Something went wrong — try again' }, { status: 500 })
  }
}

// POST — books through the one booking system (Spec 3, lib/booking.ts):
// { bookableId | experienceId | vendorId (its table), date, time, partySize,
//   note?, requestKey? (a double tap makes one booking), allowOverlap?,
//   crew?: userIds on the same trip (booking for the crew), pickup?, dropoff? }
// → 201 the booking: CONFIRMED (instant) or REQUESTED (on request).
// Errors carry a code the app acts on: OVERLAP (with overlaps), JUST_TAKEN
// (with next free times), WALLET_SHORT, COMING_SOON, NOT_BOOKABLE…
const createSchema = z.object({
  bookableId: id.optional(),
  experienceId: id.optional(),
  vendorId: id.optional(),
  date: dateOnly,
  time: hhmm,
  partySize: z.number().int().min(1).max(60).default(1),
  note: text(280).optional(),
  requestKey: z.string().max(80).optional(),
  allowOverlap: z.boolean().optional(),
  crew: z.array(id).max(20).optional(),
  pickup: text(200).optional(),
  dropoff: text(200).optional(),
}).refine(b => [b.bookableId, b.experienceId, b.vendorId].filter(Boolean).length === 1, 'Pick one thing to book')

export async function POST(request: Request) {
  const auth = await requireUser(request, { verified: true, message: 'Log in to book' })
  if (!auth.ok) return auth.response
  const parsed = await parseBody(request, createSchema)
  if (!parsed.ok) return parsed.response
  const b = parsed.data
  try {
    const bookable = b.bookableId
      ? await prisma.bookable.findUnique({ where: { id: b.bookableId } })
      : b.experienceId
        ? await prisma.bookable.findUnique({ where: { experienceId: b.experienceId } })
        : await prisma.bookable.findFirst({ where: { vendorId: b.vendorId, kind: 'TABLE', active: true }, orderBy: { createdAt: 'asc' } })
    if (!bookable) return NextResponse.json({ error: 'This can’t be booked on ETA. Call or message them instead.', code: 'NOT_BOOKABLE' }, { status: 409 })
    // Booking for the crew: only people on the booker's trip that day.
    let crewUserIds: string[] = []
    if (b.crew?.length) {
      const tripId = await tripCovering(auth.user.id, b.date)
      const onTrip = tripId ? await prisma.tripMember.findMany({ where: { tripId, userId: { in: b.crew }, status: { notIn: ['left', 'removed'] } }, select: { userId: true } }) : []
      crewUserIds = onTrip.map(m => m.userId!).filter(Boolean)
      if (crewUserIds.length !== new Set(b.crew.filter(x => x !== auth.user.id)).size) return NextResponse.json({ error: 'Everyone on the booking has to be on your trip', code: 'NOT_CREW' }, { status: 400 })
    }
    const booking = await book(auth.user.id, { bookableId: bookable.id, day: b.date, time: b.time, partySize: b.partySize, note: b.note, requestKey: b.requestKey, allowOverlap: b.allowOverlap, crewUserIds, pickup: b.pickup, dropoff: b.dropoff })
    return NextResponse.json({ ...booking, view: bookingView({ ...booking, bookable }) }, { status: 201 })
  } catch (error) {
    if (error instanceof BookingError) return NextResponse.json({ error: error.message, code: error.code, ...error.extra }, { status: error.status })
    console.error('Error creating booking:', error)
    return NextResponse.json({ error: 'Something went wrong — try again' }, { status: 500 })
  }
}
