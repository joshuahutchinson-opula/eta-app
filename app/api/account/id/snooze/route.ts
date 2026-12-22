// POST — "Not now" on the ID prompt: not asked again for 30 days.
import { NextResponse } from 'next/server'
import { requireUser } from '@/lib/auth-server'
import { snoozeIdPrompt } from '@/lib/id-verify'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  const auth = await requireUser(request)
  if (!auth.ok) return auth.response
  return NextResponse.json({ until: await snoozeIdPrompt(auth.user.id) })
}
