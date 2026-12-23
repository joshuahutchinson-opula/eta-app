// POST /api/bookings/split — book for the crew and split the cost (Spec 4):
// { bookableId | experienceId, date, time, partySize, mode: EVEN | AMOUNT, shares: [{ userId, cents? }],
//   note?, requestKey? }. Shares add up exactly to the price; the booker's
// share is paid now and holds the places; everyone else is asked for theirs.
// Behind PAYMENTS_LIVE.
import { NextResponse } from 'next/server'
import { requireUser } from '@/lib/auth-server'
import { BookingError } from '@/lib/booking'
import { prisma } from '@/lib/prisma'
import { tripCovering } from '@/lib/booking'
import { ON_TRIP } from '@/lib/trip'
import { shortName } from '@/lib/privacy'
import { splitBooking, SplitError } from '@/lib/splits'
import { dateOnly, hhmm, id, parseBody, text, z } from '@/lib/validate'

export const dynamic = 'force-dynamic'

// GET ?date=2026-12-24 — who the booker can split with: their trip's crew that day.
export async function GET(request: Request) {
  const auth = await requireUser(request)
  if (!auth.ok) return auth.response
  const date = new URL(request.url).searchParams.get('date') ?? ''
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return NextResponse.json({ crew: [] })
  const tripId = await tripCovering(auth.user.id, date)
  const members = tripId ? await prisma.tripMember.findMany({ where: { tripId, ...ON_TRIP, userId: { not: auth.user.id } }, select: { userId: true, user: { select: { name: true } } } }) : []
  return NextResponse.json({ crew: members.filter(m => m.userId).map(m => ({ id: m.userId, name: shortName(m.user?.name) })) })
}

const schema = z.object({
  bookableId: id.optional(),
  experienceId: id.optional(),
  date: dateOnly,
  time: hhmm,
  partySize: z.number().int().min(1).max(60),
  mode: z.enum(['EVEN', 'AMOUNT']),
  shares: z.array(z.object({ userId: id, cents: z.number().int().positive().optional() })).min(1).max(20),
  note: text(280).optional(),
  requestKey: z.string().max(80).optional(),
}).refine(b => Boolean(b.bookableId) !== Boolean(b.experienceId), 'Pick one thing to book')

export async function POST(request: Request) {
  const auth = await requireUser(request, { verified: true, phone: true, message: 'Log in to book' })
  if (!auth.ok) return auth.response
  const parsed = await parseBody(request, schema)
  if (!parsed.ok) return parsed.response
  const b = parsed.data
  try {
    const bookableId = b.bookableId ?? (await prisma.bookable.findUnique({ where: { experienceId: b.experienceId! }, select: { id: true } }))?.id
    if (!bookableId) return NextResponse.json({ error: 'This can’t be booked on ETA. Call or message them instead.', code: 'NOT_BOOKABLE' }, { status: 409 })
    const out = await splitBooking(auth.user.id, { bookableId, day: b.date, time: b.time, partySize: b.partySize, mode: b.mode, shares: b.shares, note: b.note, requestKey: b.requestKey })
    return NextResponse.json(out, { status: 201 })
  } catch (e) {
    if (e instanceof SplitError || e instanceof BookingError) return NextResponse.json({ error: e.message, code: e.code, ...e.extra }, { status: e.status })
    throw e
  }
}
