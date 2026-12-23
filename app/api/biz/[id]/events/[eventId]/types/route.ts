// POST — add a ticket type.
import { NextResponse } from 'next/server'
import { requireBusiness } from '@/lib/biz'
import { addType } from '@/lib/promoter'
import { bizError } from '@/lib/biz-route'
import { parseBody } from '@/lib/validate'
import { typeSchema } from '../../schema'

export const dynamic = 'force-dynamic'

export async function POST(request: Request, { params }: { params: { id: string; eventId: string } }) {
  const a = await requireBusiness(request, params.id, 'edit_listing')
  if (!a.ok) return a.response
  const parsed = await parseBody(request, typeSchema)
  if (!parsed.ok) return parsed.response
  try {
    return NextResponse.json({ type: await addType(params.id, params.eventId, parsed.data) }, { status: 201 })
  } catch (e) {
    return bizError(e)
  }
}
