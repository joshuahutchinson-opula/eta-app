// POST { enabled?, renew? } — the organiser turns the trip link off or on,
// or makes a new one (the old one stops working).
import { NextResponse } from 'next/server'
import { requireUser } from '@/lib/auth-server'
import { parseBody, z } from '@/lib/validate'
import * as T from '@/lib/trip'
import { tripFail } from '@/lib/trip-route'

export const dynamic = 'force-dynamic'
type P = { params: { id: string } }

export async function POST(request: Request, { params }: P) {
  const auth = await requireUser(request)
  if (!auth.ok) return auth.response
  const parsed = await parseBody(request, z.object({ enabled: z.boolean().optional(), renew: z.boolean().optional() }))
  if (!parsed.ok) return parsed.response
  try { return NextResponse.json(await T.setLink(auth.user.id, params.id, parsed.data)) } catch (e) { return tripFail(e) }
}
