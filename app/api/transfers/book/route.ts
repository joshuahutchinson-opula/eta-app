// POST /api/transfers/book { serviceId, lat, lng, dropoff, partySize, payWith, pickupAt? }
// (signed in, verified) — book a vetted airport transfer at its fixed price,
// priced again on the server. payWith "wallet" pays now from the ETA Wallet;
// "driver" confirms the ride and the guest pays the driver that fixed price.
// The ride is shared with ETA (a confirmed booking with pickup and drop-off).
// pickupAt (ISO) books ahead for the arrival (the countdown's "Book Your
// Ride"); without it the ride leaves as soon as it's ready.
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { cantBookReason, notAvailable } from '@/lib/biz'
import { requireUser } from '@/lib/auth-server'
import { airportByCode, fareFor, roadTrip } from '@/lib/transfers'
import { book, BookingError } from '@/lib/booking'
import { addJmDays, jmDay, jmTime } from '@/lib/jm-time'
import { comingSoon, paymentsLive } from '@/lib/flags'
import { sendReceipt } from '@/lib/booking-notify'
import { id, lat, lng, parseBody, text, z } from '@/lib/validate'

export const dynamic = 'force-dynamic'

/** The half-hour at or after hh:mm, or null past 23:30. */
function nextHalfHour(hhmm: string): string | null {
  const [h, m] = hhmm.split(':').map(Number)
  const mins = Math.ceil((h * 60 + m) / 30) * 30
  if (mins >= 24 * 60) return null
  return `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`
}

const schema = z.object({
  serviceId: id,
  lat,
  lng,
  dropoff: text(160).min(1),
  partySize: z.number().int().min(1).max(30).default(1),
  // Rides are paid in full now (Spec 3); payWith is accepted for older apps and ignored.
  payWith: z.enum(['wallet', 'driver']).default('wallet'),
  requestKey: z.string().max(80).optional(),
  pickupAt: z.string().datetime().optional()
})

export async function POST(request: Request) {
  if (!paymentsLive()) return comingSoon()
  const auth = await requireUser(request, { verified: true, phone: true, notPaused: true, message: 'Log in to book your ride' })
  if (!auth.ok) return auth.response
  const parsed = await parseBody(request, schema)
  if (!parsed.ok) return parsed.response
  const b = parsed.data
  try {
    const service = await prisma.transferService.findFirst({ where: { id: b.serviceId, active: true }, include: { vendor: { select: { id: true, name: true, state: true, closedOn: true } } } })
    const airport = airportByCode(service?.airport)
    if (!service || !airport) return NextResponse.json({ error: 'That ride isn’t available any more' }, { status: 404 })
    const why = cantBookReason(service.vendor)
    if (why) return notAvailable(why)
    if (b.partySize > service.seats) return NextResponse.json({ error: `That vehicle seats ${service.seats}` }, { status: 400 })
    const price = fareFor(service, roadTrip(airport, { lat: b.lat, lng: b.lng }).km)
    const soonest = Date.now() + service.readyMinutes * 60000
    const pickup = b.pickupAt ? new Date(b.pickupAt) : null
    if (pickup && (pickup.getTime() < Date.now() - 600000 || pickup.getTime() > Date.now() + 365 * 86400000)) return NextResponse.json({ error: 'Pick a landing time in the next year', code: 'INVALID_BODY' }, { status: 400 })

    // Through the one booking system (Spec 3): a ride is paid in full now and confirms instantly.
    const bookable = await prisma.bookable.findUnique({ where: { transferServiceId: service.id } })
    if (!bookable) return NextResponse.json({ error: 'That ride isn’t available any more' }, { status: 404 })
    const minAhead = (bookable.minAheadHours ?? 1) * 3600000
    const at = new Date(Math.max(pickup?.getTime() ?? 0, soonest, Date.now() + minAhead))
    // The next bookable time (rides run every half hour).
    let day = jmDay(at)
    let time = nextHalfHour(jmTime(at))
    if (!time) { day = addJmDays(day, 1); time = '00:00' }
    const booking = await book(auth.user.id, { bookableId: bookable.id, day, time, partySize: b.partySize, pickup: airport.name, dropoff: b.dropoff, priceCents: Math.round(price * 100), requestKey: b.requestKey, allowOverlap: true })
    const paidTx = await prisma.transaction.findFirst({ where: { bookingId: booking.id, type: 'PAYMENT' }, select: { id: true } })
    if (paidTx) await sendReceipt(paidTx.id).catch(() => {})
    const user = await prisma.user.findUnique({ where: { id: auth.user.id }, select: { walletBalance: true } })
    return NextResponse.json({ booking, transactionId: paidTx?.id ?? null, walletBalance: user?.walletBalance ?? null, paid: booking.paidCents > 0, vendor: service.vendor }, { status: 201 })
  } catch (error) {
    if (error instanceof BookingError) return NextResponse.json({ error: error.message, code: error.code, ...error.extra }, { status: error.status })
    console.error('Transfer booking failed:', error)
    return NextResponse.json({ error: 'Something went wrong — try again' }, { status: 500 })
  }
}
