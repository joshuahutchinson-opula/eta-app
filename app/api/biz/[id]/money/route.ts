// GET — the Money screen (owners, and managers the owner allows). Stage 7
// replaces these sums with the ledger: Coming to you, Next payout, Paid out.
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireBusiness } from '@/lib/biz'

export const dynamic = 'force-dynamic'

export async function GET(request: Request, { params }: { params: { id: string } }) {
  const a = await requireBusiness(request, params.id, 'see_money')
  if (!a.ok) return a.response
  const [paid, refunded] = await Promise.all([
    prisma.transaction.aggregate({ where: { vendorId: params.id, type: 'PAYMENT', status: 'COMPLETED' }, _sum: { amount: true } }),
    prisma.transaction.aggregate({ where: { vendorId: params.id, type: 'REFUND', status: 'COMPLETED' }, _sum: { amount: true } }),
  ])
  return NextResponse.json({ salesCents: Math.round((paid._sum.amount ?? 0) * 100), refundsCents: Math.round((refunded._sum.amount ?? 0) * 100) })
}
