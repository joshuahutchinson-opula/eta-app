// POST /api/vendor-app/vendors/:id/bookings/:bookingId { action, note? }
// (vendor app) — confirm, decline or complete one of the vendor's bookings.
//   confirm  PENDING → CONFIRMED
//   decline  PENDING/CONFIRMED → CANCELLED (note is passed on to the guest)
//   complete PENDING/CONFIRMED → COMPLETED, and the booking's points are paid
// The guest gets an inbox/push notification each time.
import { NextResponse } from 'next/server'
import { requireVendorAccess } from '@/lib/vendor-app'
import { moveBooking, VendorBookingError } from '@/lib/vendor-bookings'
import { parseBody, text, z } from '@/lib/validate'

export const dynamic = 'force-dynamic'

const schema = z.object({ action: z.enum(['confirm', 'decline', 'complete']), note: text(280).optional() })

export async function POST(request: Request, { params }: { params: { id: string; bookingId: string } }) {
  const access = await requireVendorAccess(request, params.id, 'bookings')
  if (!access.ok) return access.response
  const parsed = await parseBody(request, schema)
  if (!parsed.ok) return parsed.response
  try {
    return NextResponse.json(await moveBooking(access.vendor.id, params.bookingId, parsed.data.action, parsed.data.note ?? null))
  } catch (error) {
    if (error instanceof VendorBookingError) return NextResponse.json({ error: error.message }, { status: error.status })
    console.error('Error updating vendor booking:', error)
    return NextResponse.json({ error: 'Something went wrong — try again' }, { status: 500 })
  }
}
