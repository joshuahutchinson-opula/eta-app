// POST { challengeToken, response } — saves this phone's passkey.
import { NextResponse } from 'next/server'
import { requireUser } from '@/lib/auth-server'
import { registerPasskey } from '@/lib/step-up'
import { parseBody, z } from '@/lib/validate'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  const auth = await requireUser(request)
  if (!auth.ok) return auth.response
  const parsed = await parseBody(request, z.object({ challengeToken: z.string(), response: z.any() }))
  if (!parsed.ok) return parsed.response
  const ok = await registerPasskey(auth.user.id, parsed.data.challengeToken, parsed.data.response)
  return ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: 'Face ID couldn’t be turned on — try again' }, { status: 400 })
}
