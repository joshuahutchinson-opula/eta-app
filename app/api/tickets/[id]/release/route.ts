// POST — back out of a hold before paying: the ticket goes back on sale.
import { NextResponse } from 'next/server'
import { requireUser } from '@/lib/auth-server'
import { cancelHold } from '@/lib/event-tickets'
import { ticketFail } from '@/lib/ticket-route'

export const dynamic = 'force-dynamic'

export async function POST(request: Request, { params }: { params: { id: string } }) {
  const auth = await requireUser(request)
  if (!auth.ok) return auth.response
  try {
    await cancelHold(auth.user.id, params.id)
    return NextResponse.json({ ok: true })
  } catch (error) {
    return ticketFail(error)
  }
}
