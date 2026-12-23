import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { onBookingCompleted } from '@/lib/booking-events'
import { canActForVendor, requireUser } from '@/lib/auth-server'
import { parseBody, z } from '@/lib/validate'
import { moveBooking, VendorBookingError } from '@/lib/vendor-bookings'
import { bookingView } from '@/lib/booking'

export const dynamic = 'force-dynamic'

// GET — one booking, for its owner (or an admin).
export async function GET(request: Request, { params }: { params: { id: string } }) {
  const auth = await requireUser(request)
  if (!auth.ok) return auth.response
  try {
    const booking = await prisma.booking.findUnique({
      where: { id: params.id },
      include: {
        user: { select: { id: true, name: true } },
        experience: true,
        vendor: { select: { id: true, name: true, images: true, neighborhood: true, lat: true, lng: true } },
        accommodation: { select: { id: true, name: true, media: true, city: true, lat: true, lng: true } },
        bookable: { select: { name: true } },
        guests: { select: { userId: true } }
      }
    })
    const onIt = booking && (booking.userId === auth.user.id || booking.guests.some(g => g.userId === auth.user.id))
    if (!booking || (!onIt && auth.user.role !== 'ADMIN')) {
      return NextResponse.json({ error: 'Not found' }, { status: 404 })
    }
    // view: what the Show vendor screen needs (status, code, QR) — Spec 3 proof of payment.
    return NextResponse.json({ ...booking, view: bookingView(booking) })
  } catch (error) {
    console.error('Error fetching booking:', error)
    return NextResponse.json({ error: 'Something went wrong — try again' }, { status: 500 })
  }
}

// PUT { status } — the operator side (admins now; the vendor app later)
// confirms, completes or cancels a booking. Travelers cancel and reschedule
// through /cancel and /reschedule, which apply the cancellation policy.
const schema = z.object({ status: z.enum(['CONFIRMED', 'COMPLETED', 'CANCELLED']) })

export async function PUT(request: Request, { params }: { params: { id: string } }) {
  const auth = await requireUser(request)
  if (!auth.ok) return auth.response
  const parsed = await parseBody(request, schema)
  if (!parsed.ok) return parsed.response
  try {
    const before = await prisma.booking.findUnique({ where: { id: params.id }, select: { status: true, vendorId: true, experience: { select: { stops: { where: { vendorId: { not: null } }, orderBy: { order: 'asc' }, take: 1, select: { vendorId: true } } } } } })
    if (!before) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    const vendorId = before.vendorId ?? before.experience?.stops[0]?.vendorId
    if (!(await canActForVendor(auth.user, vendorId, 'bookings'))) return NextResponse.json({ error: 'Only the vendor or an ETA admin can do that' }, { status: 403 })
    if (vendorId && ['PENDING', 'REQUESTED', 'CONFIRMED'].includes(before.status)) {
      // Through the one booking system, so money and notices follow the rules.
      const action = parsed.data.status === 'CONFIRMED' ? 'confirm' : parsed.data.status === 'COMPLETED' ? 'arrived' : before.status === 'CONFIRMED' ? 'cancel' : 'decline'
      try { return NextResponse.json(await moveBooking(vendorId, params.id, action)) } catch (e) {
        if (e instanceof VendorBookingError) return NextResponse.json({ error: e.message }, { status: e.status })
        throw e
      }
    }
    const booking = await prisma.booking.update({
      where: { id: params.id },
      data: { status: parsed.data.status, ...(parsed.data.status === 'CANCELLED' ? { cancelledAt: new Date() } : {}) }
    })
    if (before.status !== 'COMPLETED' && booking.status === 'COMPLETED') await onBookingCompleted(booking.id)
    return NextResponse.json(booking)
  } catch (error) {
    console.error('Error updating booking:', error)
    return NextResponse.json({ error: 'Something went wrong — try again' }, { status: 500 })
  }
}
