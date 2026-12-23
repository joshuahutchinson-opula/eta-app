// Door mode (Spec 5). GET — the guest list to download before doors open
// (names, ticket types, photos; no money), with check-in counts.
// POST { code | ticketId, deviceId, direction? } — scan one ticket in (or
// out, when re-entry is on). ticketId is for a guest found by name.
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireBusiness } from '@/lib/biz'
import { checkInById, doorCounts, doorList, scanTicket } from '@/lib/door'
import { parseBody, z } from '@/lib/validate'

export const dynamic = 'force-dynamic'

async function mine(vendorId: string, eventId: string) {
  const ev = await prisma.event.findUnique({ where: { id: eventId }, select: { vendorId: true } })
  return ev?.vendorId === vendorId
}

export async function GET(request: Request, { params }: { params: { id: string; eventId: string } }) {
  const a = await requireBusiness(request, params.id, 'door')
  if (!a.ok) return a.response
  if (!(await mine(params.id, params.eventId))) return NextResponse.json({ error: 'Not one of your events' }, { status: 404 })
  return NextResponse.json({ list: await doorList(params.eventId), counts: await doorCounts(params.eventId) })
}

export async function POST(request: Request, { params }: { params: { id: string; eventId: string } }) {
  const a = await requireBusiness(request, params.id, 'door')
  if (!a.ok) return a.response
  if (!(await mine(params.id, params.eventId))) return NextResponse.json({ error: 'Not one of your events' }, { status: 404 })
  const parsed = await parseBody(request, z.object({ code: z.string().trim().min(4).max(200).optional(), ticketId: z.string().min(1).optional(), deviceId: z.string().min(4).max(80), direction: z.enum(['IN', 'OUT']).optional() }))
  if (!parsed.ok) return parsed.response
  const opts = { deviceId: parsed.data.deviceId, direction: parsed.data.direction, staffId: a.user.id }
  if (parsed.data.ticketId) return NextResponse.json(await checkInById(params.eventId, parsed.data.ticketId, new Date(), opts))
  if (!parsed.data.code) return NextResponse.json({ error: 'Scan a code' }, { status: 400 })
  return NextResponse.json(await scanTicket(params.eventId, parsed.data.code, new Date(), opts))
}
