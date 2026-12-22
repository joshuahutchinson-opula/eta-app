// GET — one event, with its interested count, whether the caller is
// interested, and (for in-app tickets) how many are left.
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { userIdFromRequest } from '@/lib/auth-server'
import { ticketsLeft } from '@/lib/tickets'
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
      ticketsLeft: event.inAppTickets ? await ticketsLeft(event.id, event.ticketCapacity) : null
    })
  } catch (error) {
    console.error('Error fetching event:', error)
    return NextResponse.json({ error: 'Something went wrong — try again' }, { status: 500 })
  }
}
