// GET — the promoter's events (door staff see them too, without money).
// POST — create an event; ETA checks it before it's published.
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { can, requireBusiness } from '@/lib/biz'
import { createEvent } from '@/lib/promoter'
import { bizError } from '@/lib/biz-route'
import { parseBody } from '@/lib/validate'
import { eventSchema } from './schema'

export const dynamic = 'force-dynamic'

export async function GET(request: Request, { params }: { params: { id: string } }) {
  const a = await requireBusiness(request, params.id, 'door')
  if (!a.ok) return a.response
  const full = a.asAdmin || can(a.member, 'edit_listing')
  const events = await prisma.event.findMany({
    where: { vendorId: params.id, ...(full ? {} : { status: 'LIVE' }) },
    orderBy: { startAt: 'asc' },
    select: { id: true, title: true, startAt: true, endAt: true, venueName: true, status: true, qrMode: true, ...(full ? { refundRule: true, sellBack: true, reentry: true, types: { select: { id: true, name: true, kind: true, quantity: true, taken: true, endedAt: true, ...(can(a.member, 'see_money') || a.asAdmin ? { priceCents: true } : {}) } } } : {}) },
  })
  return NextResponse.json({ events })
}

export async function POST(request: Request, { params }: { params: { id: string } }) {
  const a = await requireBusiness(request, params.id, 'edit_listing')
  if (!a.ok) return a.response
  const parsed = await parseBody(request, eventSchema)
  if (!parsed.ok) return parsed.response
  try {
    return NextResponse.json({ event: await createEvent(params.id, parsed.data) }, { status: 201 })
  } catch (e) {
    return bizError(e)
  }
}
