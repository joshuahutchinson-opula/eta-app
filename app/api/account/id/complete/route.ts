// POST { ref } — the provider has finished: store only the result.
import { NextResponse } from 'next/server'
import { requireUser } from '@/lib/auth-server'
import { completeIdCheck } from '@/lib/id-verify'
import { parseBody, z } from '@/lib/validate'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  const auth = await requireUser(request)
  if (!auth.ok) return auth.response
  const parsed = await parseBody(request, z.object({ ref: z.string().min(1).max(200) }))
  if (!parsed.ok) return parsed.response
  const r = await completeIdCheck(auth.user.id, parsed.data.ref)
  return NextResponse.json({ status: r.status })
}
