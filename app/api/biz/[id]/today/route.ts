// GET ?since=ISO — the Today screen: payments (newest first; with ?since only
// newer ones, so the screen can poll every 2 seconds), requests waiting for
// an answer, today's bookings and reservations, tonight's events.
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { isClosedToday, requireBusiness } from '@/lib/biz'
import { paymentsSince } from '@/lib/biz-pay'
import { jmDay, jmDayEnd, jmDayStart } from '@/lib/jm-time'
import { paymentsLive } from '@/lib/flags'
import { shortName } from '@/lib/privacy'

export const dynamic = 'force-dynamic'

export async function GET(request: Request, { params }: { params: { id: string } }) {
  const a = await requireBusiness(request, params.id, 'take_payments')
  if (!a.ok) return a.response
  const now = new Date()
  const start = jmDayStart(jmDay(now))
  const end = jmDayEnd(jmDay(now))
  const sinceRaw = new URL(request.url).searchParams.get('since')
  const since = sinceRaw && !Number.isNaN(Date.parse(sinceRaw)) ? new Date(Math.max(Date.parse(sinceRaw), start.getTime())) : start
  const payments = await paymentsSince(params.id, since)
  if (sinceRaw) return NextResponse.json({ payments, at: now.toISOString() })

  const v = await prisma.vendor.findUniqueOrThrow({ where: { id: params.id }, select: { state: true, closedOn: true, businessTypes: true } })
  const [requests, bookings, reservations, events] = await Promise.all([
    prisma.booking.findMany({ where: { vendorId: params.id, status: 'PENDING' }, orderBy: { date: 'asc' }, take: 50, include: { user: { select: { name: true } } } }),
    prisma.booking.findMany({ where: { vendorId: params.id, status: { in: ['CONFIRMED', 'COMPLETED'] }, date: { gte: start, lte: end } }, orderBy: [{ date: 'asc' }, { time: 'asc' }], include: { user: { select: { name: true } } } }),
    prisma.reservationRequest.findMany({ where: { vendorId: params.id, date: { gte: start, lte: end } }, orderBy: { date: 'asc' }, include: { user: { select: { name: true } } } }),
    v.businessTypes.includes('PROMOTER')
      ? prisma.event.findMany({ where: { vendorId: params.id, startAt: { gte: start, lte: end } }, select: { id: true, title: true, startAt: true, _count: { select: { tickets: true } } } })
      : Promise.resolve([]),
  ])
  const checkedIn = events.length ? await prisma.ticket.groupBy({ by: ['eventId'], where: { eventId: { in: events.map(e => e.id) }, status: 'USED' }, _count: true }) : []
  const booking = (b: (typeof bookings)[number]) => ({ id: b.id, name: shortName(b.user.name), partySize: b.partySize, date: b.date, time: b.time, status: b.status, priority: b.priority, paid: b.totalPrice > 0 ? 'Paid' : 'Pay at the place' })
  return NextResponse.json({
    at: now.toISOString(),
    state: v.state,
    closedToday: isClosedToday(v, now),
    paymentsLive: paymentsLive(),
    payments,
    requests: requests.map(booking),
    bookings: bookings.map(booking),
    reservations: reservations.map(r => ({ id: r.id, name: shortName(r.user.name), partySize: r.partySize, date: r.date, time: r.time, status: r.status, note: r.note })),
    events: events.map(e => ({ id: e.id, title: e.title, startAt: e.startAt, sold: e._count.tickets, checkedIn: checkedIn.find(c => c.eventId === e.id)?._count ?? 0 })),
  })
}
