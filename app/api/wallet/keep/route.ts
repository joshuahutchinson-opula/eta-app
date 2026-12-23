// POST { keep } — "Keep my balance for next time" (Spec 1): the leftover
// isn't refunded when the trip ends; it stays until "Refund my balance".
import { NextResponse } from 'next/server'
import { requireUser } from '@/lib/auth-server'
import { parseBody, z } from '@/lib/validate'
import { setKeepBalance } from '@/lib/wallet'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  const auth = await requireUser(request)
  if (!auth.ok) return auth.response
  const parsed = await parseBody(request, z.object({ keep: z.boolean() }))
  if (!parsed.ok) return parsed.response
  return NextResponse.json(await setKeepBalance(auth.user.id, parsed.data.keep))
}
