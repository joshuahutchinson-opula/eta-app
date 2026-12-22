// POST { email } — send a ticket to another ETA user, who becomes its
// holder (Spec 5). Up to 2 hours before the start; the old QR stops
// working at once (a new code). Needs Face ID / passcode (X-Step-Up: send_ticket).
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireUser } from '@/lib/auth-server'
import { requireStepUp } from '@/lib/step-up'
import { settings } from '@/lib/settings'
import { ticketCode } from '@/lib/tickets'
import { parseBody, z } from '@/lib/validate'

export const dynamic = 'force-dynamic'

export async function POST(request: Request, { params }: { params: { id: string } }) {
  const auth = await requireUser(request, { message: 'Log in to send a ticket' })
  if (!auth.ok) return auth.response
  const step = requireStepUp(request, auth.user.id, 'send_ticket')
  if (step) return step
  const parsed = await parseBody(request, z.object({ email: z.string().trim().toLowerCase().email() }))
  if (!parsed.ok) return parsed.response
  const ticket = await prisma.ticket.findUnique({ where: { id: params.id }, include: { event: { select: { startAt: true, title: true } } } })
  if (!ticket || ticket.userId !== auth.user.id) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  if (ticket.status !== 'CONFIRMED') return NextResponse.json({ error: 'This ticket can’t be sent' }, { status: 409 })
  const hours = (await settings('tickets')).transferUntilHoursBefore
  if (ticket.event.startAt.getTime() - Date.now() < hours * 3_600_000) return NextResponse.json({ error: `Tickets can be sent until ${hours} hours before the start`, code: 'TOO_LATE' }, { status: 409 })
  const to = await prisma.user.findFirst({ where: { email: { equals: parsed.data.email, mode: 'insensitive' }, closedAt: null, wipedAt: null }, select: { id: true, name: true } })
  if (!to) return NextResponse.json({ error: 'There’s no ETA account with that email. Ask them to sign up first.', code: 'NO_ACCOUNT' }, { status: 404 })
  if (to.id === auth.user.id) return NextResponse.json({ error: 'That’s you' }, { status: 400 })
  const already = await prisma.ticket.count({ where: { eventId: ticket.eventId, userId: to.id, status: 'CONFIRMED' } })
  if (already) return NextResponse.json({ error: `${to.name.split(' ')[0]} already has a ticket for this event`, code: 'HAS_TICKET' }, { status: 409 })
  // New holder, new code: the old QR stops working at once.
  const updated = await prisma.ticket.updateMany({ where: { id: ticket.id, userId: auth.user.id, status: 'CONFIRMED' }, data: { userId: to.id, code: ticketCode() } })
  if (!updated.count) return NextResponse.json({ error: 'This ticket can’t be sent' }, { status: 409 })
  return NextResponse.json({ ok: true, to: to.name.split(' ')[0] })
}
