// POST /api/bookings/:id/pay — after the vendor accepts an on-request
// booking and the wallet was short: the guest has topped up and pays what's
// due now; the booking is confirmed (Spec 3). Behind PAYMENTS_LIVE.
import { NextResponse } from 'next/server'
import { requireUser } from '@/lib/auth-server'
import { paymentsLive } from '@/lib/flags'
import { BookingError, payAcceptedBooking } from '@/lib/booking'

export const dynamic = 'force-dynamic'

export async function POST(request: Request, { params }: { params: { id: string } }) {
  const auth = await requireUser(request, { verified: true, phone: true, notPaused: true })
  if (!auth.ok) return auth.response
  if (!paymentsLive()) return NextResponse.json({ error: 'Coming soon', code: 'COMING_SOON' }, { status: 403 })
  try {
    return NextResponse.json(await payAcceptedBooking(auth.user.id, params.id))
  } catch (e) {
    if (e instanceof BookingError) return NextResponse.json({ error: e.message, code: e.code, ...e.extra }, { status: e.status })
    throw e
  }
}
