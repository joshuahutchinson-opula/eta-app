// POST { typeId } — reserve and pay for a table (one person). Then add the
// crew with POST /api/event-tables/:id/members; each still buys their own entry.
// A verified phone only when the table costs something (Spec 6, reserveTable).
import { NextResponse } from 'next/server'
import { requireUser } from '@/lib/auth-server'
import { reserveTable } from '@/lib/event-tickets'
import { ticketFail } from '@/lib/ticket-route'
import { parseBody, z } from '@/lib/validate'

export const dynamic = 'force-dynamic'

export async function POST(request: Request, { params }: { params: { id: string } }) {
  const auth = await requireUser(request, { verified: true, notPaused: true })
  if (!auth.ok) return auth.response
  const parsed = await parseBody(request, z.object({ typeId: z.string().min(1) }))
  if (!parsed.ok) return parsed.response
  try {
    const table = await reserveTable(auth.user.id, params.id, parsed.data.typeId)
    return NextResponse.json({ table }, { status: 201 })
  } catch (error) {
    return ticketFail(error)
  }
}
