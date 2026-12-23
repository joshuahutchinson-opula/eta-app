// POST { note } — "Report a problem" on a receipt (Spec 1): goes to the
// vendor first and to ETA if the vendor doesn't answer within 48 hours.
// Customers can't refund themselves.
import { NextResponse } from 'next/server'
import { requireUser } from '@/lib/auth-server'
import { parseBody, z } from '@/lib/validate'
import { reportProblem } from '@/lib/wallet'
import { walletFail } from '@/lib/wallet-route'

export const dynamic = 'force-dynamic'

export async function POST(request: Request, { params }: { params: { id: string } }) {
  const auth = await requireUser(request)
  if (!auth.ok) return auth.response
  const parsed = await parseBody(request, z.object({ note: z.string().trim().min(3).max(1000) }))
  if (!parsed.ok) return parsed.response
  try {
    const p = await reportProblem(auth.user.id, params.id, parsed.data.note)
    return NextResponse.json({ problem: { id: p.id, status: p.status } }, { status: 201 })
  } catch (e) {
    return walletFail(e)
  }
}
