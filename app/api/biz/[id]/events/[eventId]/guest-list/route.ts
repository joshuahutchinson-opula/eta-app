// POST { name, phone? } — a free guest-list ticket. It scans like any
// ticket and earns no points.
import { NextResponse } from 'next/server'
import { requireBusiness } from '@/lib/biz'
import { addGuest } from '@/lib/promoter'
import { bizError } from '@/lib/biz-route'
import { parseBody, z } from '@/lib/validate'

export const dynamic = 'force-dynamic'

export async function POST(request: Request, { params }: { params: { id: string; eventId: string } }) {
  const a = await requireBusiness(request, params.id, 'edit_listing')
  if (!a.ok) return a.response
  const parsed = await parseBody(request, z.object({ name: z.string().trim().min(1).max(80), phone: z.string().trim().regex(/^\+\d{7,15}$/).nullish() }))
  if (!parsed.ok) return parsed.response
  try {
    const t = await addGuest(params.id, params.eventId, parsed.data)
    return NextResponse.json({ ticketId: t.id, code: t.code }, { status: 201 })
  } catch (e) {
    return bizError(e)
  }
}
