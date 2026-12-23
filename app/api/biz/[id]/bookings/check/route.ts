// POST /api/biz/:id/bookings/check { code } | { bookingId }
// Proof of payment at the door (Spec 3): scanning the guest's booking QR,
// typing the 6-letter code or tapping their name in Today all give the same
// answer from ETA — PAID · amount · name + party, or Collect the balance —
// and complete the booking once. Anything else: "Not valid" with the reason.
import { NextResponse } from 'next/server'
import { requireBusiness } from '@/lib/biz'
import { checkBooking } from '@/lib/booking'
import { parseBody, z } from '@/lib/validate'

export const dynamic = 'force-dynamic'

const schema = z.object({ code: z.string().trim().max(40).optional(), bookingId: z.string().max(64).optional() }).refine(b => b.code || b.bookingId, 'Scan or type the code')

export async function POST(request: Request, { params }: { params: { id: string } }) {
  const a = await requireBusiness(request, params.id, 'bookings')
  if (!a.ok) return a.response
  const parsed = await parseBody(request, schema)
  if (!parsed.ok) return parsed.response
  return NextResponse.json(await checkBooking(params.id, parsed.data))
}
