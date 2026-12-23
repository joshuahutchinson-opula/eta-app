// GET — one of my packages with its stops and bookings.
// DELETE — cancel it: every booking in it under its own cancellation rule.
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireUser } from '@/lib/auth-server'
import { cancelBooking, cancelRefundCents } from '@/lib/booking'
import { packageStops } from '@/lib/packages'
import { tripFail } from '@/lib/trip-route'

export const dynamic = 'force-dynamic'

async function mine(userId: string, id: string) {
  const p = await prisma.tripPackage.findUnique({ where: { id }, include: { bookings: true } })
  return p && p.userId === userId ? p : null
}

export async function GET(request: Request, { params }: { params: { id: string } }) {
  const auth = await requireUser(request)
  if (!auth.ok) return auth.response
  const p = await mine(auth.user.id, params.id)
  if (!p) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  return NextResponse.json({ id: p.id, title: p.title, day: p.day, partySize: p.partySize, tripId: p.tripId, stops: packageStops(p), bookings: p.bookings.map(b => ({ id: b.id, status: b.status, time: b.time, code: b.code, priceCents: b.priceCents, refundIfCancelledCents: cancelRefundCents(b, 'GUEST') })) })
}

export async function DELETE(request: Request, { params }: { params: { id: string } }) {
  const auth = await requireUser(request)
  if (!auth.ok) return auth.response
  const p = await mine(auth.user.id, params.id)
  if (!p) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  try {
    let refundCents = 0
    for (const b of p.bookings) {
      if (!['CONFIRMED', 'REQUESTED', 'PENDING'].includes(b.status)) continue
      const r = await cancelBooking(b.id, 'GUEST', { userId: auth.user.id })
      refundCents += r.refundCents
    }
    return NextResponse.json({ ok: true, refundCents })
  } catch (error) {
    return tripFail(error)
  }
}
