// POST { code, amountCents | percentBps, typeIds?, maxUses? } — a promo code.
import { NextResponse } from 'next/server'
import { requireBusiness } from '@/lib/biz'
import { addPromoCode } from '@/lib/promoter'
import { bizError } from '@/lib/biz-route'
import { parseBody, z } from '@/lib/validate'

export const dynamic = 'force-dynamic'

export async function POST(request: Request, { params }: { params: { id: string; eventId: string } }) {
  const a = await requireBusiness(request, params.id, 'edit_listing')
  if (!a.ok) return a.response
  const parsed = await parseBody(request, z.object({
    code: z.string().trim().regex(/^[A-Za-z0-9]{3,20}$/),
    amountCents: z.number().int().min(1).nullish(),
    percentBps: z.number().int().min(1).max(10_000).nullish(),
    typeIds: z.array(z.string()).max(20).optional(),
    maxUses: z.number().int().min(1).nullish(),
  }))
  if (!parsed.ok) return parsed.response
  try {
    return NextResponse.json({ promoCode: await addPromoCode(params.id, params.eventId, parsed.data) }, { status: 201 })
  } catch (e) {
    return bizError(e)
  }
}
