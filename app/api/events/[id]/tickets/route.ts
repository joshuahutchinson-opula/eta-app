// GET — what Get tickets shows: ticket types with prices (the price paid,
// nothing added), what's left, the refund rule, my ticket or hold, the
// waitlist and which of my crew are going.
// POST { typeId, source? } — hold one ticket for 10 minutes (free tickets
// are confirmed at once). One ticket per account per event. Every ticket
// needs a verified email and an unpaused account; a verified phone only when
// the type's stored price is above zero (Spec 6, checked in holdTicket).
import { NextResponse } from 'next/server'
import { requireUser, userIdFromRequest } from '@/lib/auth-server'
import { holdTicket, ticketsView } from '@/lib/event-tickets'
import { ticketFail } from '@/lib/ticket-route'
import { parseBody, z } from '@/lib/validate'

export const dynamic = 'force-dynamic'

export async function GET(request: Request, { params }: { params: { id: string } }) {
  const view = await ticketsView(params.id, userIdFromRequest(request))
  if (!view) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  return NextResponse.json(view)
}

export async function POST(request: Request, { params }: { params: { id: string } }) {
  const auth = await requireUser(request, { verified: true, notPaused: true, message: 'Log in to get tickets' })
  if (!auth.ok) return auth.response
  const parsed = await parseBody(request, z.object({ typeId: z.string().min(1), source: z.enum(['link', 'crew', 'eta']).optional() }))
  if (!parsed.ok) return parsed.response
  try {
    const t = await holdTicket(auth.user.id, params.id, parsed.data)
    return NextResponse.json({ ticketId: t.id, status: t.status, holdUntil: t.holdUntil, priceCents: t.priceCents }, { status: 201 })
  } catch (error) {
    return ticketFail(error)
  }
}
