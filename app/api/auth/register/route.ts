// POST — password sign-up is retired (Spec 6): new accounts are made with
// Apple, Google or an email code (/api/auth/email/start). Existing password
// accounts still sign in at /api/auth/login.
import { NextResponse } from 'next/server'

export const dynamic = 'force-dynamic'

export async function POST() {
  return NextResponse.json({ error: 'Sign up with Apple, Google or your email', code: 'USE_EMAIL_CODE' }, { status: 410 })
}
