// GET — the business's money (Spec 1 vendor screens): balance Held and
// Available, payouts with their statements. Owners, and managers the owner
// lets see money.
import { NextResponse } from 'next/server'
import { requireBusiness } from '@/lib/biz'
import { vendorMoney } from '@/lib/payouts'

export const dynamic = 'force-dynamic'

export async function GET(request: Request, { params }: { params: { id: string } }) {
  const a = await requireBusiness(request, params.id, 'see_money')
  if (!a.ok) return a.response
  const problems = await (await import('@/lib/prisma')).prisma.paymentProblem.findMany({ where: { vendorId: params.id, status: 'OPEN' }, orderBy: { createdAt: 'asc' } })
  return NextResponse.json({ ...(await vendorMoney(params.id)), problems })
}
