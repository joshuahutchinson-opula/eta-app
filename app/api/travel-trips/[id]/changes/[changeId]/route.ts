// POST /api/travel-trips/:id/changes/:changeId { approve, confirm? } — the
// organiser approves (applies) or declines a crew member's suggested change
// (Spec 4). If it cancels bookings, 409 CONFIRM with the refunds first.
import { NextResponse } from 'next/server'
import { requireUser } from '@/lib/auth-server'
import { answerChange, TripError } from '@/lib/travel-trips'
import { parseBody, z } from '@/lib/validate'

export const dynamic = 'force-dynamic'

export async function POST(request: Request, { params }: { params: { id: string; changeId: string } }) {
  const auth = await requireUser(request)
  if (!auth.ok) return auth.response
  const parsed = await parseBody(request, z.object({ approve: z.boolean(), confirm: z.boolean().optional() }))
  if (!parsed.ok) return parsed.response
  try {
    return NextResponse.json({ trip: await answerChange(auth.user.id, params.id, params.changeId, parsed.data.approve, parsed.data.confirm ?? false) })
  } catch (error) {
    if (error instanceof TripError) return NextResponse.json({ error: error.message, code: error.code, ...error.extra }, { status: error.status })
    console.error('Trip change failed:', error)
    return NextResponse.json({ error: 'Something went wrong — try again' }, { status: 500 })
  }
}
