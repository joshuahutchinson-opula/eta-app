// POST { userIds } — the table's owner adds people from their trip crew.
import { NextResponse } from 'next/server'
import { requireUser } from '@/lib/auth-server'
import { addToTable } from '@/lib/event-tickets'
import { ticketFail } from '@/lib/ticket-route'
import { parseBody, z } from '@/lib/validate'

export const dynamic = 'force-dynamic'

export async function POST(request: Request, { params }: { params: { id: string } }) {
  const auth = await requireUser(request)
  if (!auth.ok) return auth.response
  const parsed = await parseBody(request, z.object({ userIds: z.array(z.string().min(1)).min(1).max(30) }))
  if (!parsed.ok) return parsed.response
  try {
    return NextResponse.json({ table: await addToTable(auth.user.id, params.id, parsed.data.userIds) })
  } catch (error) {
    return ticketFail(error)
  }
}
