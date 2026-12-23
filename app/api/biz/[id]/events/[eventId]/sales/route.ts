// GET — live sales by ticket type, money taken, where buyers came from,
// check-ins, and what the promoter will be paid and when. Money: see_money.
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireBusiness } from '@/lib/biz'
import { earnings, sales } from '@/lib/promoter'

export const dynamic = 'force-dynamic'

export async function GET(request: Request, { params }: { params: { id: string; eventId: string } }) {
  const a = await requireBusiness(request, params.id, 'see_money')
  if (!a.ok) return a.response
  const ev = await prisma.event.findUnique({ where: { id: params.eventId }, select: { vendorId: true } })
  if (!ev || ev.vendorId !== params.id) return NextResponse.json({ error: 'Not one of your events' }, { status: 404 })
  return NextResponse.json({ sales: await sales(params.eventId), payout: await earnings(params.eventId) })
}
