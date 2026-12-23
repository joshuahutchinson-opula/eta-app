// PATCH { …changes, confirm? } — change availability. Existing bookings stay;
// if the change would overbook, 409 OVERBOOK lists them first and confirm:
// true saves anyway.
import { NextResponse } from 'next/server'
import { requireBusiness } from '@/lib/biz'
import { parseBody, z } from '@/lib/validate'
import { OverbookWarning, updateBookable } from '@/lib/bookables'
import { bookableSchema } from '../schema'

export const dynamic = 'force-dynamic'

export async function PATCH(request: Request, { params }: { params: { id: string; bookableId: string } }) {
  const a = await requireBusiness(request, params.id, 'edit_listing')
  if (!a.ok) return a.response
  const parsed = await parseBody(request, bookableSchema.partial().extend({ confirm: z.boolean().optional() }))
  if (!parsed.ok) return parsed.response
  const { confirm, ...change } = parsed.data
  try {
    const r = await updateBookable(params.id, params.bookableId, change, confirm)
    return r ? NextResponse.json(r) : NextResponse.json({ error: 'Not found' }, { status: 404 })
  } catch (e) {
    if (e instanceof OverbookWarning) return NextResponse.json({ error: e.message, code: 'OVERBOOK', overbooked: e.overbooked }, { status: 409 })
    throw e
  }
}
