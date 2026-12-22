// POST /api/vendor-app/vendors/:id/reservations/:reservationId { action, note? }
// (vendor app) — confirm, decline or complete a table request.
//   confirm  REQUESTED → CONFIRMED (guest notified)
//   decline  REQUESTED/CONFIRMED → DECLINED (guest notified, with the note)
//   complete REQUESTED/CONFIRMED → COMPLETED (the guest came)
import { NextResponse } from 'next/server'
import { requireVendorAccess } from '@/lib/vendor-app'
import { moveReservation, VendorBookingError } from '@/lib/vendor-bookings'
import { parseBody, text, z } from '@/lib/validate'

export const dynamic = 'force-dynamic'

const schema = z.object({ action: z.enum(['confirm', 'decline', 'complete']), note: text(280).optional() })

export async function POST(request: Request, { params }: { params: { id: string; reservationId: string } }) {
  const access = await requireVendorAccess(request, params.id, 'bookings')
  if (!access.ok) return access.response
  const parsed = await parseBody(request, schema)
  if (!parsed.ok) return parsed.response
  try {
    return NextResponse.json(await moveReservation(access.vendor.id, params.reservationId, parsed.data.action, parsed.data.note))
  } catch (error) {
    if (error instanceof VendorBookingError) return NextResponse.json({ error: error.message }, { status: error.status })
    console.error('Error updating reservation:', error)
    return NextResponse.json({ error: 'Something went wrong — try again' }, { status: 500 })
  }
}
