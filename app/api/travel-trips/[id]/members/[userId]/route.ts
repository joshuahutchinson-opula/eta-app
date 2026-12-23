// DELETE — the organiser removes someone (their bookings go with them).
// POST { organiser: true } — the organiser hands the role over to them.
import { NextResponse } from 'next/server'
import { requireUser } from '@/lib/auth-server'
import { parseBody, z } from '@/lib/validate'
import * as T from '@/lib/trip'
import { tripFail } from '@/lib/trip-route'

export const dynamic = 'force-dynamic'
type P = { params: { id: string; userId: string } }

export async function DELETE(request: Request, { params }: P) {
  const auth = await requireUser(request)
  if (!auth.ok) return auth.response
  try { return NextResponse.json(await T.removeMember(auth.user.id, params.id, params.userId)) } catch (e) { return tripFail(e) }
}

export async function POST(request: Request, { params }: P) {
  const auth = await requireUser(request)
  if (!auth.ok) return auth.response
  const parsed = await parseBody(request, z.object({ organiser: z.literal(true) }))
  if (!parsed.ok) return parsed.response
  try { await T.handOver(auth.user.id, params.id, params.userId); return NextResponse.json({ ok: true }) } catch (e) { return tripFail(e) }
}
