// POST { eventId, code } — Door mode: check a ticket in (one scan in).
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireBusiness } from '@/lib/biz'
import { scanTicket } from '@/lib/door'
import { parseBody, z } from '@/lib/validate'

export const dynamic = 'force-dynamic'

export async function POST(request: Request, { params }: { params: { id: string } }) {
  const a = await requireBusiness(request, params.id, 'door')
  if (!a.ok) return a.response
  const parsed = await parseBody(request, z.object({ eventId: z.string().min(1), code: z.string().trim().min(4).max(200), deviceId: z.string().min(4).max(80).optional() }))
  if (!parsed.ok) return parsed.response
  const ev = await prisma.event.findUnique({ where: { id: parsed.data.eventId }, select: { vendorId: true } })
  if (!ev || ev.vendorId !== params.id) return NextResponse.json({ error: 'Not one of your events' }, { status: 404 })
  return NextResponse.json(await scanTicket(parsed.data.eventId, parsed.data.code, new Date(), { deviceId: parsed.data.deviceId, staffId: a.user.id }))
}
