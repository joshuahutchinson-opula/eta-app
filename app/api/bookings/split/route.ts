// POST /api/bookings/split — book for the crew and split the cost (Spec 4):
// { bookableId, date, time, partySize, mode: EVEN | AMOUNT, shares: [{ userId, cents? }],
//   note?, requestKey? }. Shares add up exactly to the price; the booker's
// share is paid now and holds the places; everyone else is asked for theirs.
// Behind PAYMENTS_LIVE.
import { NextResponse } from 'next/server'
import { requireUser } from '@/lib/auth-server'
import { BookingError } from '@/lib/booking'
import { splitBooking, SplitError } from '@/lib/splits'
import { dateOnly, hhmm, id, parseBody, text, z } from '@/lib/validate'

export const dynamic = 'force-dynamic'

const schema = z.object({
  bookableId: id,
  date: dateOnly,
  time: hhmm,
  partySize: z.number().int().min(1).max(60),
  mode: z.enum(['EVEN', 'AMOUNT']),
  shares: z.array(z.object({ userId: id, cents: z.number().int().positive().optional() })).min(1).max(20),
  note: text(280).optional(),
  requestKey: z.string().max(80).optional(),
})

export async function POST(request: Request) {
  const auth = await requireUser(request, { verified: true, phone: true, message: 'Log in to book' })
  if (!auth.ok) return auth.response
  const parsed = await parseBody(request, schema)
  if (!parsed.ok) return parsed.response
  const b = parsed.data
  try {
    const out = await splitBooking(auth.user.id, { bookableId: b.bookableId, day: b.date, time: b.time, partySize: b.partySize, mode: b.mode, shares: b.shares, note: b.note, requestKey: b.requestKey })
    return NextResponse.json(out, { status: 201 })
  } catch (e) {
    if (e instanceof SplitError || e instanceof BookingError) return NextResponse.json({ error: e.message, code: e.code, ...e.extra }, { status: e.status })
    throw e
  }
}
