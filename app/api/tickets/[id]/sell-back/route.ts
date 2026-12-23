// POST — Sell back (when the promoter allows it): the ticket goes to the
// waitlist first, then back on sale at the same price. A full refund when
// someone buys it; if nobody does, it stays yours.
// DELETE — keep it after all (unless someone is buying it right now).
import { NextResponse } from 'next/server'
import { requireUser } from '@/lib/auth-server'
import { keepTicket, sellBack } from '@/lib/event-tickets'
import { ticketFail } from '@/lib/ticket-route'

export const dynamic = 'force-dynamic'

export async function POST(request: Request, { params }: { params: { id: string } }) {
  const auth = await requireUser(request)
  if (!auth.ok) return auth.response
  try {
    const t = await sellBack(auth.user.id, params.id)
    return NextResponse.json({ ok: true, sellBackAt: t.sellBackAt })
  } catch (error) {
    return ticketFail(error)
  }
}

export async function DELETE(request: Request, { params }: { params: { id: string } }) {
  const auth = await requireUser(request)
  if (!auth.ok) return auth.response
  try {
    await keepTicket(auth.user.id, params.id)
    return NextResponse.json({ ok: true })
  } catch (error) {
    return ticketFail(error)
  }
}
