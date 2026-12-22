// POST { action, targetId, reason, data? } — an admin action (Spec 7 tools):
// approve/decline/pause/unpause/remove a business, check a licence, approve
// a name or location change, refund a payment, adjust points, pause or
// unpause an account. Every one needs a reason and is logged with who did
// it. Removing a business and refunds over the limit wait for a second admin.
import { NextResponse } from 'next/server'
import { requireAdminUser } from '@/lib/admin-route'
import { ADMIN_ACTIONS, runAdminAction } from '@/lib/admin'
import { bizError } from '@/lib/biz-route'
import { parseBody, z } from '@/lib/validate'

export const dynamic = 'force-dynamic'

const schema = z.object({
  action: z.enum(ADMIN_ACTIONS),
  targetId: z.string().min(1).max(60),
  reason: z.string().trim().max(500).default(''),
  data: z.record(z.unknown()).optional(),
})

export async function POST(request: Request) {
  const auth = await requireAdminUser(request)
  if (!auth.ok) return auth.response
  const parsed = await parseBody(request, schema)
  if (!parsed.ok) return parsed.response
  try {
    const r = await runAdminAction(auth.user.id, parsed.data)
    return NextResponse.json(r, { status: r.status === 'PENDING' ? 202 : 200 })
  } catch (e) {
    return bizError(e)
  }
}
