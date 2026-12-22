// POST { email } — change email, step 1: needs Face ID / passcode
// (X-Step-Up: change_contact), then a code goes to the new address.
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireUser } from '@/lib/auth-server'
import { requireStepUp } from '@/lib/step-up'
import { CodeError, sendEmailCode } from '@/lib/email-codes'
import { parseBody, z } from '@/lib/validate'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  const auth = await requireUser(request)
  if (!auth.ok) return auth.response
  const step = requireStepUp(request, auth.user.id, 'change_contact')
  if (step) return step
  const parsed = await parseBody(request, z.object({ email: z.string().trim().toLowerCase().email().max(254) }))
  if (!parsed.ok) return parsed.response
  const taken = await prisma.user.findFirst({ where: { email: { equals: parsed.data.email, mode: 'insensitive' }, wipedAt: null, id: { not: auth.user.id } }, select: { id: true } })
  if (taken) return NextResponse.json({ error: 'That email is on another account', code: 'EMAIL_TAKEN' }, { status: 409 })
  try {
    await sendEmailCode(parsed.data.email, 'CHANGE_EMAIL', auth.user.id)
    return NextResponse.json({ sent: true })
  } catch (e) {
    if (e instanceof CodeError) return NextResponse.json({ error: e.message, code: e.code }, { status: 429 })
    throw e
  }
}
