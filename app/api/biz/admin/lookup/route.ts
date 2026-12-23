// GET ?q= — look up any guest or business: history, wallet, bookings,
// tickets, points, with every money movement. Read-only.
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireAdminUser } from '@/lib/admin-route'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const auth = await requireAdminUser(request)
  if (!auth.ok) return auth.response
  const q = (new URL(request.url).searchParams.get('q') ?? '').trim()
  if (q.length < 2) return NextResponse.json({ people: [], businesses: [] })
  const [people, businesses] = await Promise.all([
    prisma.user.findMany({
      where: { OR: [{ id: q }, { email: { contains: q, mode: 'insensitive' } }, { name: { contains: q, mode: 'insensitive' } }, { phone: { contains: q } }] },
      take: 10,
      select: {
        id: true, name: true, email: true, phone: true, walletBalance: true, points: true, pausedAt: true, pausedReason: true, closedAt: true, createdAt: true,
        transactions: { orderBy: { createdAt: 'desc' }, take: 50, select: { id: true, type: true, amount: true, status: true, description: true, createdAt: true, vendorId: true, staffId: true, refundOfId: true } },
        bookings: { orderBy: { date: 'desc' }, take: 20, select: { id: true, status: true, date: true, totalPrice: true, vendorId: true } },
        tickets: { orderBy: { createdAt: 'desc' }, take: 20, select: { id: true, status: true, eventId: true, totalPrice: true } },
        pointsLedger: { orderBy: { createdAt: 'desc' }, take: 50, select: { points: true, kind: true, reason: true, createdAt: true } },
      },
    }),
    prisma.vendor.findMany({
      where: { OR: [{ id: q }, { name: { contains: q, mode: 'insensitive' } }] },
      take: 10,
      select: {
        id: true, name: true, state: true, stateReason: true, city: true, payoutHoldUntil: true, fraudReview: true,
        members: { where: { removedAt: null }, select: { userId: true, role: true } },
        transactions: { orderBy: { createdAt: 'desc' }, take: 50, select: { id: true, type: true, amount: true, status: true, userId: true, staffId: true, createdAt: true, refundOfId: true } },
      },
    }),
  ])
  return NextResponse.json({ people, businesses })
}
