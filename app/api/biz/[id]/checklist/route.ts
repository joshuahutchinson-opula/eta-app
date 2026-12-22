// GET — where the business is on the way to Live: what ETA still needs for
// approval, and what the set-up checklist still needs.
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { approvalMissing, goLiveMissing, requireBusiness } from '@/lib/biz'

export const dynamic = 'force-dynamic'

export async function GET(request: Request, { params }: { params: { id: string } }) {
  const a = await requireBusiness(request, params.id, 'edit_listing')
  if (!a.ok) return a.response
  const v = await prisma.vendor.findUniqueOrThrow({ where: { id: params.id }, select: { state: true, stateReason: true, appliedAt: true } })
  return NextResponse.json({ state: v.state, reason: v.stateReason, appliedAt: v.appliedAt, forApproval: await approvalMissing(params.id), toGoLive: await goLiveMissing(params.id) })
}
