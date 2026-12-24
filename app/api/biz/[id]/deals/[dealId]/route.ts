// DELETE — end a deal now (guests who already claimed it keep their code).
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireBusiness } from '@/lib/biz'

export const dynamic = 'force-dynamic'

export async function DELETE(request: Request, { params }: { params: { id: string; dealId: string } }) {
  const a = await requireBusiness(request, params.id, 'edit_listing')
  if (!a.ok) return a.response
  const ended = await prisma.flashDeal.updateMany({ where: { id: params.dealId, vendorId: params.id, expires: { gt: new Date() } }, data: { expires: new Date() } })
  return ended.count ? NextResponse.json({ ok: true }) : NextResponse.json({ error: 'Not found' }, { status: 404 })
}
