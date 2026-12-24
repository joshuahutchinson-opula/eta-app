// app/api/handoff/route.ts — "Send to my phone" from the web hand-off card.
// POST { job, path } → { via: 'push' | 'email', devices }.
import { NextResponse } from 'next/server'
import { requireUser } from '@/lib/auth-server'
import { parseBody, z } from '@/lib/validate'
import { rateLimit } from '@/lib/rate-limit'
import { HANDOFF_JOBS, sendToPhone, type HandoffJob } from '@/lib/handoff'

export const dynamic = 'force-dynamic'

const schema = z.object({
  job: z.enum(Object.keys(HANDOFF_JOBS) as [HandoffJob, ...HandoffJob[]]),
  path: z.string().min(1).max(300),
})

export async function POST(request: Request) {
  const auth = await requireUser(request, { message: 'Log in to send this to your phone' })
  if (!auth.ok) return auth.response
  const limited = rateLimit('handoff', auth.user.id)
  if (limited) return limited
  const parsed = await parseBody(request, schema)
  if (!parsed.ok) return parsed.response
  const result = await sendToPhone(auth.user.id, parsed.data.job, parsed.data.path)
  if (!result.ok) return NextResponse.json({ error: 'That link can’t be sent', code: result.reason }, { status: 400 })
  return NextResponse.json({ via: result.via, devices: result.devices })
}
