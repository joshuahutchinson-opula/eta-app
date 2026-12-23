// app/api/reservations/route.ts — table bookings (Spec 3: one booking
// system; reservation requests were moved into Booking with kind TABLE).
// GET  → the caller's table bookings, in the shape My Bookings reads.
// POST { vendorId, date, time, partySize, note?, requestKey?, allowOverlap? }
//      (signed in, verified) → books the vendor's table (lib/booking.ts).
//      A vendor with no availability set can't be booked: NOT_BOOKABLE.
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireUser } from '@/lib/auth-server'
import { dateOnly, hhmm, id, parseBody, text, z } from '@/lib/validate'
import { book, BookingError } from '@/lib/booking'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const auth = await requireUser(request, { message: 'Log in to see your reservations' })
  if (!auth.ok) return auth.response
  try {
    const rows = await prisma.booking.findMany({
      where: { userId: auth.user.id, kind: 'TABLE' },
      orderBy: { date: 'asc' },
      include: { vendor: { select: { id: true, name: true, images: true, neighborhood: true, lat: true, lng: true } } },
    })
    return NextResponse.json(rows.map(r => ({
      id: r.id, date: r.date, time: r.time ?? '', partySize: r.partySize, note: r.note, code: r.code,
      status: r.status === 'PENDING' ? 'REQUESTED' : r.status, vendorNote: r.declineReason === 'SUGGESTED' && r.suggestedTime ? `Suggested ${r.suggestedTime.toISOString()}` : null,
      vendor: r.vendor,
    })))
  } catch (error) {
    console.error('Error fetching reservations:', error)
    return NextResponse.json({ error: 'Something went wrong — try again' }, { status: 500 })
  }
}

const schema = z.object({
  vendorId: id,
  date: dateOnly,
  time: hhmm,
  partySize: z.number().int().min(1).max(30).default(2),
  note: text(280).optional(),
  requestKey: z.string().max(80).optional(),
  allowOverlap: z.boolean().optional(),
})

export async function POST(request: Request) {
  const auth = await requireUser(request, { verified: true, message: 'Log in to request a reservation' })
  if (!auth.ok) return auth.response
  const parsed = await parseBody(request, schema)
  if (!parsed.ok) return NextResponse.json({ error: 'Pick a date and time' }, { status: 400 })
  const { vendorId, date, time, partySize, note, requestKey, allowOverlap } = parsed.data
  try {
    const table = await prisma.bookable.findFirst({ where: { vendorId, kind: 'TABLE', active: true }, orderBy: { createdAt: 'asc' } })
    if (!table) return NextResponse.json({ error: 'This spot doesn’t take bookings on ETA. Call or message them instead.', code: 'NOT_BOOKABLE' }, { status: 409 })
    const b = await book(auth.user.id, { bookableId: table.id, day: date, time, partySize, note, requestKey, allowOverlap })
    return NextResponse.json(b, { status: 201 })
  } catch (error) {
    if (error instanceof BookingError) return NextResponse.json({ error: error.message, code: error.code, ...error.extra }, { status: error.status })
    console.error('Error creating reservation:', error)
    return NextResponse.json({ error: 'Something went wrong — try again' }, { status: 500 })
  }
}
