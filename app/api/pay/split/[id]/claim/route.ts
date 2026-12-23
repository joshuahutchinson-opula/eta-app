// POST /api/pay/split/:id/claim { lines: [0, 2] } — "Pay for what I had": the
// bill lines I had. A line tapped by several people is shared between them.
import { NextResponse } from 'next/server'
import { requireUser } from '@/lib/auth-server'
import { SplitError } from '@/lib/splits'
import { claimLines } from '@/lib/table-split'
import { parseBody, z } from '@/lib/validate'

export const dynamic = 'force-dynamic'

export async function POST(request: Request, { params }: { params: { id: string } }) {
  const auth = await requireUser(request, { phone: true })
  if (!auth.ok) return auth.response
  const parsed = await parseBody(request, z.object({ lines: z.array(z.number().int().min(0).max(200)).max(200) }))
  if (!parsed.ok) return parsed.response
  try {
    return NextResponse.json(await claimLines(auth.user.id, params.id, parsed.data.lines))
  } catch (e) {
    if (e instanceof SplitError) return NextResponse.json({ error: e.message, code: e.code, ...e.extra }, { status: e.status })
    throw e
  }
}
