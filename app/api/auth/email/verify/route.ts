// POST { email, code } →
//   an existing account: { token, user } (a closed account within 30 days reopens)
//   a new email: { needsProfile: true, signupTicket } → /api/auth/signup
// Codes last 10 minutes, work once, and 5 wrong tries lock the email for 15.
import { NextResponse } from 'next/server'
import jwt from 'jsonwebtoken'
import { prisma } from '@/lib/prisma'
import { checkEmailCode, CodeError } from '@/lib/email-codes'
import { jwtSecret, publicUser } from '@/lib/auth-server'
import { createSession } from '@/lib/sessions'
import { reopenIfClosed } from '@/lib/account'
import { parseBody, z } from '@/lib/validate'

export const dynamic = 'force-dynamic'

const schema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  code: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit code'),
})

export async function POST(request: Request) {
  const parsed = await parseBody(request, schema)
  if (!parsed.ok) return parsed.response
  const { email, code } = parsed.data
  try {
    await checkEmailCode(email, 'SIGN_IN', code)
  } catch (e) {
    if (e instanceof CodeError) return NextResponse.json({ error: e.message, code: e.code }, { status: e.code === 'LOCKED' ? 429 : 400 })
    throw e
  }
  const user = await prisma.user.findFirst({ where: { email: { equals: email, mode: 'insensitive' }, wipedAt: null } })
  if (!user) {
    // Proves this email was just verified, for the sign-up step.
    const signupTicket = jwt.sign({ signupEmail: email }, jwtSecret(), { expiresIn: '30m' })
    return NextResponse.json({ needsProfile: true, signupTicket })
  }
  if (!(await reopenIfClosed(user))) return NextResponse.json({ error: 'This account was closed' }, { status: 403 })
  const fresh = user.emailVerifiedAt ? user : await prisma.user.update({ where: { id: user.id }, data: { emailVerifiedAt: new Date() } })
  const token = await createSession(fresh, request)
  return NextResponse.json({ token, user: publicUser({ ...fresh, closedAt: null }) })
}
