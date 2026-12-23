// PATCH — change a ticket type, or { end: true } to end it early. A sold
// type's price can't change and its place can't be lowered.
// DELETE — remove a type that has never sold.
import { NextResponse } from 'next/server'
import { requireBusiness } from '@/lib/biz'
import { removeType, updateType } from '@/lib/promoter'
import { bizError } from '@/lib/biz-route'
import { parseBody, z } from '@/lib/validate'
import { typeSchema } from '../../../schema'

export const dynamic = 'force-dynamic'

export async function PATCH(request: Request, { params }: { params: { id: string; eventId: string; typeId: string } }) {
  const a = await requireBusiness(request, params.id, 'edit_listing')
  if (!a.ok) return a.response
  const parsed = await parseBody(request, typeSchema.partial().extend({ end: z.boolean().optional() }))
  if (!parsed.ok) return parsed.response
  try {
    return NextResponse.json({ type: await updateType(params.id, params.eventId, params.typeId, parsed.data) })
  } catch (e) {
    return bizError(e)
  }
}

export async function DELETE(request: Request, { params }: { params: { id: string; eventId: string; typeId: string } }) {
  const a = await requireBusiness(request, params.id, 'edit_listing')
  if (!a.ok) return a.response
  try {
    await removeType(params.id, params.eventId, params.typeId)
    return NextResponse.json({ ok: true })
  } catch (e) {
    return bizError(e)
  }
}
