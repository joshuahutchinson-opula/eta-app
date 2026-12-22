// POST { signupTicket, name, residence: "LOCAL" | "VISITOR", acceptTerms: true }
// → { token, user }. The ticket comes from /api/auth/email/verify, so the
// email is already verified. Links used before sign-up (Bring Your Crew,
// trip, partner) and the phone's guest data follow with /api/account/claim.
import { NextResponse } from 'next/server'
import jwt from 'jsonwebtoken'
import { prisma } from '@/lib/prisma'
import { jwtSecret, publicUser } from '@/lib/auth-server'
import { createSession } from '@/lib/sessions'
import { TERMS_VERSION } from '@/lib/legal'
import { parseBody, z } from '@/lib/validate'

export const dynamic = 'force-dynamic'

const schema = z.object({
  signupTicket: z.string().min(10),
  name: z.string().trim().min(1, 'Add your name').max(60),
  residence: z.enum(['LOCAL', 'VISITOR']),
  acceptTerms: z.literal(true, { errorMap: () => ({ message: 'Agree to the Terms and Privacy Policy to continue' }) }),
})

export async function POST(request: Request) {
  const parsed = await parseBody(request, schema)
  if (!parsed.ok) return parsed.response
  let email: string
  try {
    email = (jwt.verify(parsed.data.signupTicket, jwtSecret()) as { signupEmail?: string }).signupEmail ?? ''
  } catch {
    return NextResponse.json({ error: 'That took too long — ask for a new code', code: 'EXPIRED' }, { status: 400 })
  }
  if (!email) return NextResponse.json({ error: 'Ask for a new code', code: 'EXPIRED' }, { status: 400 })
  // One account per email: a second sign-up with the same email signs in.
  const existing = await prisma.user.findFirst({ where: { email: { equals: email, mode: 'insensitive' }, wipedAt: null } })
  const user = existing ?? await prisma.user.create({
    data: {
      email,
      name: parsed.data.name,
      travelerType: parsed.data.residence,
      currency: parsed.data.residence === 'LOCAL' ? 'JMD' : 'USD',
      emailVerifiedAt: new Date(),
      termsVersion: TERMS_VERSION,
      termsAcceptedAt: new Date(),
    },
  })
  const token = await createSession(user, request)
  return NextResponse.json({ token, user: publicUser(user), existing: Boolean(existing) })
}
