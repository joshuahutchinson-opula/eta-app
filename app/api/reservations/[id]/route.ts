// /api/reservations/:id — a table booking (Spec 3).
// PATCH { status: 'CONFIRMED' | 'DECLINED' } — the vendor's Accept or Decline
//        (team members with the bookings permission).
// DELETE — the guest cancels (free bookings: any time, no charge).
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { canActForVendor, requireUser } from '@/lib/auth-server'
import { parseBody, text, z } from '@/lib/validate'
import { BookingError, cancelBooking } from '@/lib/booking'
import { moveBooking, VendorBookingError } from '@/lib/vendor-bookings'

export const dynamic = 'force-dynamic'

const schema = z.object({ status: z.enum(['CONFIRMED', 'DECLINED']), note: text(280).optional() })

export async function PATCH(request: Request, { params }: { params: { id: string } }) {
  const auth = await requireUser(request)
  if (!auth.ok) return auth.response
  const parsed = await parseBody(request, schema)
  if (!parsed.ok) return parsed.response
  try {
    const row = await prisma.booking.findUnique({ where: { id: params.id }, select: { vendorId: true } })
    if (!row?.vendorId) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    if (!(await canActForVendor(auth.user, row.vendorId, 'bookings'))) return NextResponse.json({ error: 'Only the vendor can do that' }, { status: 403 })
    return NextResponse.json(await moveBooking(row.vendorId, params.id, parsed.data.status === 'CONFIRMED' ? 'confirm' : 'decline', { note: parsed.data.note ?? null }))
  } catch (error) {
    if (error instanceof VendorBookingError) return NextResponse.json({ error: error.message }, { status: error.status })
    console.error('Error updating reservation:', error)
    return NextResponse.json({ error: 'Something went wrong — try again' }, { status: 500 })
  }
}

export async function DELETE(request: Request, { params }: { params: { id: string } }) {
  const auth = await requireUser(request)
  if (!auth.ok) return auth.response
  try {
    const r = await cancelBooking(params.id, 'GUEST', { userId: auth.user.id })
    return NextResponse.json({ ok: true, refundCents: r.refundCents })
  } catch (error) {
    if (error instanceof BookingError) return NextResponse.json({ error: error.message, code: error.code }, { status: error.status })
    console.error('Error cancelling reservation:', error)
    return NextResponse.json({ error: 'Something went wrong — try again' }, { status: 500 })
  }
}
