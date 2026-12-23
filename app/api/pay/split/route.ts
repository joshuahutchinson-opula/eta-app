// POST /api/pay/split { code, mode?: ITEMS | AMOUNT | EVEN, totalCents?, people? }
// — Split in Scan & Pay (Spec 4): starts splitting the scanned bill (or a
// total the payer types), or joins the split already started on that bill.
// Behind PAYMENTS_LIVE.
import { NextResponse } from 'next/server'
import { requireUser } from '@/lib/auth-server'
import { PayCodeError } from '@/lib/biz-pay'
import { SplitError } from '@/lib/splits'
import { startTableSplit } from '@/lib/table-split'
import { id, parseBody, z } from '@/lib/validate'

export const dynamic = 'force-dynamic'

const schema = z.object({
  code: z.string().min(10).max(2000),
  mode: z.enum(['ITEMS', 'AMOUNT', 'EVEN']).optional(),
  totalCents: z.number().int().positive().optional(),
  people: z.array(id).max(20).optional(),
})

export async function POST(request: Request) {
  const auth = await requireUser(request, { phone: true })
  if (!auth.ok) return auth.response
  const parsed = await parseBody(request, schema)
  if (!parsed.ok) return parsed.response
  try {
    return NextResponse.json(await startTableSplit(auth.user.id, parsed.data), { status: 201 })
  } catch (e) {
    if (e instanceof SplitError) return NextResponse.json({ error: e.message, code: e.code, ...e.extra }, { status: e.status })
    if (e instanceof PayCodeError) return NextResponse.json({ error: e.message, code: e.code }, { status: 400 })
    throw e
  }
}
