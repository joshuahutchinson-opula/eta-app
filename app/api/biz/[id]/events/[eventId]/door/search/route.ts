// GET ?q= — lost phone: find the guest by name, then check photo ID.
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireBusiness } from '@/lib/biz'
import { doorSearch } from '@/lib/door'

export const dynamic = 'force-dynamic'

export async function GET(request: Request, { params }: { params: { id: string; eventId: string } }) {
  const a = await requireBusiness(request, params.id, 'door')
  if (!a.ok) return a.response
  const ev = await prisma.event.findUnique({ where: { id: params.eventId }, select: { vendorId: true } })
  if (!ev || ev.vendorId !== params.id) return NextResponse.json({ error: 'Not one of your events' }, { status: 404 })
  const q = new URL(request.url).searchParams.get('q') ?? ''
  return NextResponse.json({ guests: await doorSearch(params.eventId, q) })
}
