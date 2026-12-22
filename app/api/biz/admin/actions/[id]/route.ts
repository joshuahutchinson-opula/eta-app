// POST { approve, reason } — a second admin decides an action waiting for them.
import { NextResponse } from 'next/server'
import { requireAdminUser } from '@/lib/admin-route'
import { decideAdminAction } from '@/lib/admin'
import { bizError } from '@/lib/biz-route'
import { parseBody, z } from '@/lib/validate'

export const dynamic = 'force-dynamic'

export async function POST(request: Request, { params }: { params: { id: string } }) {
  const auth = await requireAdminUser(request)
  if (!auth.ok) return auth.response
  const parsed = await parseBody(request, z.object({ approve: z.boolean(), reason: z.string().trim().max(500).default('') }))
  if (!parsed.ok) return parsed.response
  try {
    return NextResponse.json(await decideAdminAction(auth.user.id, params.id, parsed.data.approve, parsed.data.reason))
  } catch (e) {
    return bizError(e)
  }
}
