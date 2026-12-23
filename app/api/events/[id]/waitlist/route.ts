// POST — join the waitlist (only when every ticket type is sold out).
// DELETE — leave it (an offer you hold passes to the next person).
import { NextResponse } from 'next/server'
import { requireUser } from '@/lib/auth-server'
import { joinWaitlist, leaveWaitlist } from '@/lib/event-tickets'
import { ticketFail } from '@/lib/ticket-route'

export const dynamic = 'force-dynamic'

export async function POST(request: Request, { params }: { params: { id: string } }) {
  const auth = await requireUser(request, { verified: true })
  if (!auth.ok) return auth.response
  try {
    const e = await joinWaitlist(auth.user.id, params.id)
    return NextResponse.json({ status: e.status }, { status: 201 })
  } catch (error) {
    return ticketFail(error)
  }
}

export async function DELETE(request: Request, { params }: { params: { id: string } }) {
  const auth = await requireUser(request)
  if (!auth.ok) return auth.response
  await leaveWaitlist(auth.user.id, params.id)
  return NextResponse.json({ ok: true })
}
