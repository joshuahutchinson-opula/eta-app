// POST { amountCents } — ask ETA for part of this event's ticket money
// before it happens (owners only). Never more than 50% of its sales.
import { NextResponse } from 'next/server'
import { requireBusiness } from '@/lib/biz'
import { requestEarlyPayout } from '@/lib/promoter'
import { bizError } from '@/lib/biz-route'
import { parseBody, z } from '@/lib/validate'

export const dynamic = 'force-dynamic'

export async function POST(request: Request, { params }: { params: { id: string; eventId: string } }) {
  const a = await requireBusiness(request, params.id, 'owner')
  if (!a.ok) return a.response
  const parsed = await parseBody(request, z.object({ amountCents: z.number().int().min(1) }))
  if (!parsed.ok) return parsed.response
  try {
    return NextResponse.json({ request: await requestEarlyPayout(params.id, params.eventId, parsed.data.amountCents) }, { status: 201 })
  } catch (e) {
    return bizError(e)
  }
}
