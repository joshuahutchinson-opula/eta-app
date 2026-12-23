// POST /api/vendor-app/vendors/:id/bookings/:bookingId { action, note?, suggestedTime? }
// (vendor app and Business App) — the vendor's answer, through the one
// booking system (Spec 3, lib/booking.ts):
//   confirm   Accept a request (takes what's due from the guest's wallet)
//   decline   Decline (anything paid comes back in full)
//   suggest   Suggest another time (declined, with the time offered)
//   arrived   Arrived (completes it), until midnight
//   no_show   No-show, after the start time and until midnight
//   cancel    The vendor cancels (always a full refund)
// The guest is told each time.
import { NextResponse } from 'next/server'
import { requireVendorAccess } from '@/lib/vendor-app'
import { moveBooking, VendorBookingError } from '@/lib/vendor-bookings'
import { parseBody, text, z } from '@/lib/validate'

export const dynamic = 'force-dynamic'

const schema = z.object({
  action: z.enum(['confirm', 'decline', 'suggest', 'arrived', 'no_show', 'cancel', 'complete']),
  note: text(280).optional(),
  suggestedTime: z.string().datetime().optional(),
})

export async function POST(request: Request, { params }: { params: { id: string; bookingId: string } }) {
  const access = await requireVendorAccess(request, params.id, 'bookings')
  if (!access.ok) return access.response
  const parsed = await parseBody(request, schema)
  if (!parsed.ok) return parsed.response
  try {
    const b = await moveBooking(access.vendor.id, params.bookingId, parsed.data.action, { note: parsed.data.note ?? null, suggestedTime: parsed.data.suggestedTime ? new Date(parsed.data.suggestedTime) : null })
    return NextResponse.json(b)
  } catch (error) {
    if (error instanceof VendorBookingError) return NextResponse.json({ error: error.message }, { status: error.status })
    console.error('Error updating vendor booking:', error)
    return NextResponse.json({ error: 'Something went wrong — try again' }, { status: 500 })
  }
}
