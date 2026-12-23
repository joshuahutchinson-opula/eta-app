// POST { token } — "This wasn't me" from a new sign-in email: signs out
// every phone, pauses the wallet and opens a support case. No login needed.
import { NextResponse } from 'next/server'
import { notMe } from '@/lib/sessions'
import { parseBody, z } from '@/lib/validate'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  const parsed = await parseBody(request, z.object({ token: z.string().min(10) }))
  if (!parsed.ok) return parsed.response
  const ok = await notMe(parsed.data.token)
  return ok
    ? NextResponse.json({ ok: true, message: 'Every phone is signed out and your wallet is paused. ETA support will be in touch.' })
    : NextResponse.json({ error: 'That link has expired' }, { status: 400 })
}
