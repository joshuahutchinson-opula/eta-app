// POST — cancel the event: every ticket and table refunded in full at once,
// automatically. Once only, even if tapped twice. The promoter is paid
// nothing for it.
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireBusiness } from '@/lib/biz'
import { cancelEvent } from '@/lib/promoter'
import { bizError } from '@/lib/biz-route'

export const dynamic = 'force-dynamic'

export async function POST(request: Request, { params }: { params: { id: string; eventId: string } }) {
  const a = await requireBusiness(request, params.id, 'edit_listing')
  if (!a.ok) return a.response
  const ev = await prisma.event.findUnique({ where: { id: params.eventId }, select: { vendorId: true } })
  if (!ev || ev.vendorId !== params.id) return NextResponse.json({ error: 'Not one of your events' }, { status: 404 })
  try {
    return NextResponse.json(await cancelEvent(params.eventId))
  } catch (e) {
    return bizError(e)
  }
}
