// PATCH — edit an event. A big change (date, venue, headliner out) tells
// every guest and offers a refund for 7 days; a small one only tells them.
import { NextResponse } from 'next/server'
import { requireBusiness } from '@/lib/biz'
import { changeEvent } from '@/lib/promoter'
import { bizError } from '@/lib/biz-route'
import { parseBody } from '@/lib/validate'
import { patchSchema } from '../schema'

export const dynamic = 'force-dynamic'

export async function PATCH(request: Request, { params }: { params: { id: string; eventId: string } }) {
  const a = await requireBusiness(request, params.id, 'edit_listing')
  if (!a.ok) return a.response
  const parsed = await parseBody(request, patchSchema)
  if (!parsed.ok) return parsed.response
  try {
    return NextResponse.json(await changeEvent(params.id, params.eventId, parsed.data))
  } catch (e) {
    return bizError(e)
  }
}
