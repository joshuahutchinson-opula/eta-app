// POST { mode } — the owner's own choice (owners only):
//   "pause"  — Closed for a while: hidden, no new bookings; existing ones stay.
//   "reopen" — back to Live after the owner's own pause.
//   "remove" — leave ETA for good: future bookings and tickets refunded in full.
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { pauseBusiness, removeBusiness, requireBusiness, unpauseBusiness } from '@/lib/biz'
import { bizError } from '@/lib/biz-route'
import { parseBody, z } from '@/lib/validate'

export const dynamic = 'force-dynamic'

const OWN_PAUSE = 'Closed for a while (owner)'

export async function POST(request: Request, { params }: { params: { id: string } }) {
  const a = await requireBusiness(request, params.id, 'owner')
  if (!a.ok) return a.response
  const parsed = await parseBody(request, z.object({ mode: z.enum(['pause', 'reopen', 'remove']) }))
  if (!parsed.ok) return parsed.response
  try {
    const v = await prisma.vendor.findUniqueOrThrow({ where: { id: params.id }, select: { state: true, stateReason: true } })
    if (parsed.data.mode === 'pause') {
      if (v.state !== 'LIVE') return NextResponse.json({ error: 'Only a live business can pause', code: 'BAD_STATE' }, { status: 409 })
      await pauseBusiness(params.id, OWN_PAUSE)
      return NextResponse.json({ state: 'PAUSED' })
    }
    if (parsed.data.mode === 'reopen') {
      // A pause ETA put on (fraud, complaints, cancellations) is lifted by ETA.
      if (v.state !== 'PAUSED' || v.stateReason !== OWN_PAUSE) return NextResponse.json({ error: 'ETA will reopen this business once the issue is fixed', code: 'BAD_STATE' }, { status: 409 })
      await unpauseBusiness(params.id)
      return NextResponse.json({ state: 'LIVE' })
    }
    const r = await removeBusiness(params.id, 'Closed by the owner')
    return NextResponse.json({ state: 'REMOVED', ...r })
  } catch (e) {
    return bizError(e)
  }
}
