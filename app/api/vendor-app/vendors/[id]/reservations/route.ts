// GET /api/vendor-app/vendors/:id/reservations?status=&from=&to= (vendor app)
// — the vendor's table requests. status: REQUESTED (waiting on the vendor) |
// CONFIRMED | DECLINED | COMPLETED; from/to: ISO dates.
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireVendorAccess } from '@/lib/vendor-app'

export const dynamic = 'force-dynamic'

const STATUSES = ['REQUESTED', 'CONFIRMED', 'DECLINED', 'COMPLETED'] as const

export async function GET(request: Request, { params }: { params: { id: string } }) {
  const access = await requireVendorAccess(request, params.id, 'bookings')
  if (!access.ok) return access.response
  const q = new URL(request.url).searchParams
  const status = STATUSES.find(s => s === q.get('status')) ?? undefined
  const from = q.get('from') ? new Date(q.get('from')!) : undefined
  const to = q.get('to') ? new Date(q.get('to')!) : undefined
  if ((from && isNaN(from.getTime())) || (to && isNaN(to.getTime()))) return NextResponse.json({ error: 'from/to must be ISO dates', code: 'INVALID_BODY' }, { status: 400 })
  try {
    const reservations = await prisma.reservationRequest.findMany({
      where: { vendorId: access.vendor.id, ...(status ? { status } : {}), ...(from || to ? { date: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } } : {}) },
      orderBy: { date: 'asc' },
      take: 500,
      include: { user: { select: { id: true, name: true, avatarUrl: true } } }
    })
    return NextResponse.json({ reservations })
  } catch (error) {
    console.error('Error listing vendor reservations:', error)
    return NextResponse.json({ error: 'Something went wrong — try again' }, { status: 500 })
  }
}
