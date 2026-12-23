// POST { email } — send a ticket to another ETA user, who becomes its
// holder (Spec 5). Up to 2 hours before the start; the old QR stops
// working at once (a new code). Needs Face ID / passcode (X-Step-Up: send_ticket).
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireUser } from '@/lib/auth-server'
import { requireStepUp } from '@/lib/step-up'
import { sendTicket } from '@/lib/event-tickets'
import { ticketFail } from '@/lib/ticket-route'
import { parseBody, z } from '@/lib/validate'

export const dynamic = 'force-dynamic'

export async function POST(request: Request, { params }: { params: { id: string } }) {
  const auth = await requireUser(request, { message: 'Log in to send a ticket' })
  if (!auth.ok) return auth.response
  const step = requireStepUp(request, auth.user.id, 'send_ticket')
  if (step) return step
  const parsed = await parseBody(request, z.object({ email: z.string().trim().toLowerCase().email() }))
  if (!parsed.ok) return parsed.response
  const to = await prisma.user.findFirst({ where: { email: { equals: parsed.data.email, mode: 'insensitive' }, closedAt: null, wipedAt: null }, select: { id: true, name: true } })
  if (!to) return NextResponse.json({ error: 'There’s no ETA account with that email. Ask them to sign up first.', code: 'NO_ACCOUNT' }, { status: 404 })
  try {
    await sendTicket(auth.user.id, params.id, to.id)
    return NextResponse.json({ ok: true, to: to.name.split(' ')[0] })
  } catch (error) {
    return ticketFail(error)
  }
}
