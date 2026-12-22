// POST → WebAuthn options to turn on Face ID / fingerprint for this phone.
import { NextResponse } from 'next/server'
import { requireUser } from '@/lib/auth-server'
import { passkeyRegistrationOptions } from '@/lib/step-up'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  const auth = await requireUser(request)
  if (!auth.ok) return auth.response
  return NextResponse.json(await passkeyRegistrationOptions(auth.user))
}
