// POST { email } → sends a 6-digit sign-in code (Spec 6). The same call
// works for signing up and signing in; /api/auth/email/verify decides which.
import { NextResponse } from 'next/server'
import { sendEmailCode, CodeError } from '@/lib/email-codes'
import { clientIp, rateLimit } from '@/lib/rate-limit'
import { parseBody, z } from '@/lib/validate'

export const dynamic = 'force-dynamic'

const schema = z.object({ email: z.string().trim().toLowerCase().email('Enter a valid email').max(254) })

export async function POST(request: Request) {
  const parsed = await parseBody(request, schema)
  if (!parsed.ok) return parsed.response
  const limited = rateLimit('emailCode', clientIp(request)) ?? rateLimit('emailCode', parsed.data.email)
  if (limited) return limited
  try {
    await sendEmailCode(parsed.data.email, 'SIGN_IN')
    return NextResponse.json({ sent: true })
  } catch (e) {
    if (e instanceof CodeError) return NextResponse.json({ error: e.message, code: e.code }, { status: 429 })
    console.error('Email code failed:', e)
    return NextResponse.json({ error: 'Something went wrong — try again' }, { status: 500 })
  }
}
