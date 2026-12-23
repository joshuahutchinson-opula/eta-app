// GET — the signed-in user's event tickets (My Bookings). Tickets for 18+
// events carry verified18 (and the ID photo) when the holder verified their
// ID (Spec 6), so the door can wave them through.
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireUser } from '@/lib/auth-server'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const auth = await requireUser(request, { message: 'Log in to see your tickets' })
  if (!auth.ok) return auth.response
  try {
    const tickets = await prisma.ticket.findMany({
      where: { userId: auth.user.id, status: { notIn: ['RELEASED'] } },
      orderBy: { createdAt: 'desc' },
      include: { type: { select: { name: true } }, event: { select: { id: true, title: true, venueName: true, startAt: true, endAt: true, imageUrl: true, lat: true, lng: true, city: true, adultOnly: true } } }
    })
    const holder = await prisma.user.findUnique({ where: { id: auth.user.id }, select: { idVerifiedAt: true, idPhotoUrl: true } })
    return NextResponse.json(tickets.map(({ qrSecret: _secret, ...t }) => ({
      ...t,
      verified18: Boolean(t.event.adultOnly && holder?.idVerifiedAt),
      verifiedPhotoUrl: t.event.adultOnly && holder?.idVerifiedAt ? holder.idPhotoUrl : null,
    })))
  } catch (error) {
    console.error('Error fetching tickets:', error)
    return NextResponse.json({ error: 'Something went wrong — try again' }, { status: 500 })
  }
}
