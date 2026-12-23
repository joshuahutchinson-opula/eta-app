// POST { amountCents, reason? } — refund all or part of a payment to the
// guest's wallet. Owners any amount; managers up to the limit the owner set;
// staff can't. Records who did it. Behind PAYMENTS_LIVE.
import { NextResponse } from 'next/server'
import { refundLimitCents, requireBusiness } from '@/lib/biz'
import { refundPayment } from '@/lib/biz-pay'
import { bizError } from '@/lib/biz-route'
import { comingSoon, paymentsLive } from '@/lib/flags'
import { parseBody, z } from '@/lib/validate'

export const dynamic = 'force-dynamic'

export async function POST(request: Request, { params }: { params: { id: string; txId: string } }) {
  const a = await requireBusiness(request, params.id, 'refund')
  if (!a.ok) return a.response
  if (!paymentsLive()) return comingSoon()
  const parsed = await parseBody(request, z.object({ amountCents: z.number().int().positive(), reason: z.string().trim().max(200).optional() }))
  if (!parsed.ok) return parsed.response
  if (a.member && parsed.data.amountCents > refundLimitCents(a.member)) {
    return NextResponse.json({ error: 'That’s over your refund limit. Ask an owner.', code: 'OVER_LIMIT' }, { status: 403 })
  }
  try {
    const r = await refundPayment({ transactionId: params.txId, amountCents: parsed.data.amountCents, byUserId: a.user.id, reason: parsed.data.reason, vendorId: params.id })
    return NextResponse.json({ refund: { id: r.id, amountCents: Math.round(r.amount * 100), staffId: r.staffId } }, { status: 201 })
  } catch (e) {
    return bizError(e)
  }
}
