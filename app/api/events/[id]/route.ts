// GET — one event, with its interested count, whether the caller is
// interested, and (for in-app tickets) how many are left. An event ETA
// hasn't checked yet is only seen by its promoter's team (Spec 5).
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { canActForVendor, requireUser, userIdFromRequest } from '@/lib/auth-server'
import { freePlaces, onSale } from '@/lib/event-tickets'
import { adultGate, liveGate } from '@/lib/adult'

export const dynamic = 'force-dynamic'

export async function GET(request: Request, { params }: { params: { id: string } }) {
  const userId = userIdFromRequest(request)
  try {
    const event = await prisma.event.findUnique({
      where: { id: params.id },
      include: { vendor: { select: { id: true, name: true, images: true, state: true } }, _count: { select: { interests: true } } }
    })
    if (!event) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    if (event.status === 'DRAFT' || event.status === 'IN_REVIEW') {
      const auth = userId ? await requireUser(request) : null
      if (!auth?.ok || !(await canActForVendor(auth.user, event.vendorId, 'door'))) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    }
    const hidden = await liveGate(request, event.vendor)
    if (hidden) return hidden
    const gate = await adultGate(request, event.adultOnly)
    if (gate) return gate
    const mine = userId ? await prisma.eventInterest.findUnique({ where: { eventId_userId: { eventId: event.id, userId } }, select: { id: true } }) : null
    const { _count, ...rest } = event
    return NextResponse.json({
      ...rest,
      interestedCount: _count.interests,
      interested: Boolean(mine),
      // Places anyone can buy now across the on-sale types (tables aside).
      ticketsLeft: event.inAppTickets
        ? (await prisma.ticketType.findMany({ where: { eventId: event.id, kind: { not: 'TABLE' } } })).filter(t => onSale(t, new Date())).reduce((n, t) => n + freePlaces(t), 0)
        : null
    })
  } catch (error) {
    console.error('Error fetching event:', error)
    return NextResponse.json({ error: 'Something went wrong — try again' }, { status: 500 })
  }
}
