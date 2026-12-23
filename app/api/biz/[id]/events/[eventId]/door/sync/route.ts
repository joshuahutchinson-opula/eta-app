// POST { deviceId, scans: [{ code, direction?, scannedAt }] } — scans this
// phone made offline. Applied oldest first; repeat syncs are safe. Returns
// each result (a ticket another phone let in first comes back Already used)
// and the fresh list.
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireBusiness } from '@/lib/biz'
import { syncScans } from '@/lib/door'
import { parseBody, z } from '@/lib/validate'

export const dynamic = 'force-dynamic'

export async function POST(request: Request, { params }: { params: { id: string; eventId: string } }) {
  const a = await requireBusiness(request, params.id, 'door')
  if (!a.ok) return a.response
  const ev = await prisma.event.findUnique({ where: { id: params.eventId }, select: { vendorId: true } })
  if (!ev || ev.vendorId !== params.id) return NextResponse.json({ error: 'Not one of your events' }, { status: 404 })
  const parsed = await parseBody(request, z.object({
    deviceId: z.string().min(4).max(80),
    scans: z.array(z.object({ code: z.string().trim().min(4).max(200), direction: z.enum(['IN', 'OUT']).optional(), scannedAt: z.string().datetime() })).max(5000),
  }))
  if (!parsed.ok) return parsed.response
  return NextResponse.json(await syncScans(params.eventId, parsed.data.deviceId, parsed.data.scans, a.user.id))
}
