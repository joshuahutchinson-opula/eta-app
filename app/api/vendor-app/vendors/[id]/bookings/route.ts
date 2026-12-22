// GET /api/vendor-app/vendors/:id/bookings?status=&from=&to= (vendor app) —
// the vendor's bookings: made with them directly, or for experiences they
// run (first stop). status: PENDING | CONFIRMED | COMPLETED | CANCELLED;
// from/to: ISO dates. Each row carries the guest, party, time, total, its
// payments and paid (a settled payment exists).
import { NextResponse } from 'next/server'
import { requireVendorAccess } from '@/lib/vendor-app'
import { bookingsForVendor } from '@/lib/vendor-bookings'

export const dynamic = 'force-dynamic'

const STATUSES = ['PENDING', 'CONFIRMED', 'COMPLETED', 'CANCELLED'] as const

export async function GET(request: Request, { params }: { params: { id: string } }) {
  const access = await requireVendorAccess(request, params.id, 'bookings')
  if (!access.ok) return access.response
  const q = new URL(request.url).searchParams
  const status = STATUSES.find(s => s === q.get('status')) ?? undefined
  const from = q.get('from') ? new Date(q.get('from')!) : undefined
  const to = q.get('to') ? new Date(q.get('to')!) : undefined
  if ((from && isNaN(from.getTime())) || (to && isNaN(to.getTime()))) return NextResponse.json({ error: 'from/to must be ISO dates', code: 'INVALID_BODY' }, { status: 400 })
  try {
    return NextResponse.json({ bookings: await bookingsForVendor(access.vendor.id, { status, from, to }) })
  } catch (error) {
    console.error('Error listing vendor bookings:', error)
    return NextResponse.json({ error: 'Something went wrong — try again' }, { status: 500 })
  }
}
