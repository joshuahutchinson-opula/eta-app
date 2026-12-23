// POST { email, code } — change email, step 2. The old address is told,
// and refunds to a new card are held for 24 hours.
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { publicUser, requireUser } from '@/lib/auth-server'
import { checkEmailCode, CodeError } from '@/lib/email-codes'
import { contactChangedEmail, send } from '@/lib/email'
import { parseBody, z } from '@/lib/validate'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  const auth = await requireUser(request)
  if (!auth.ok) return auth.response
  const parsed = await parseBody(request, z.object({ email: z.string().trim().toLowerCase().email().max(254), code: z.string().trim().regex(/^\d{6}$/) }))
  if (!parsed.ok) return parsed.response
  try {
    const r = await checkEmailCode(parsed.data.email, 'CHANGE_EMAIL', parsed.data.code)
    if (r.userId !== auth.user.id) return NextResponse.json({ error: 'Ask for a new code' }, { status: 400 })
  } catch (e) {
    if (e instanceof CodeError) return NextResponse.json({ error: e.message, code: e.code }, { status: 400 })
    throw e
  }
  const old = auth.user.email
  const user = await prisma.user.update({ where: { id: auth.user.id }, data: { email: parsed.data.email, emailVerifiedAt: new Date(), contactChangedAt: new Date() } })
  await send(contactChangedEmail(old, 'email', parsed.data.email.replace(/^(.).*(@.*)$/, '$1•••$2')))
  return NextResponse.json({ user: publicUser(user) })
}
