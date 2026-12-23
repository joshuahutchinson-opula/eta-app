// POST /api/pay/split/:id/pay { cents? (Enter my amount), tipCents?, requestKey? }
// — pay my part of the bill, plus my own tip, from my own wallet (Spec 4).
import { NextResponse } from 'next/server'
import { requireUser } from '@/lib/auth-server'
import { SplitError } from '@/lib/splits'
import { payPart } from '@/lib/table-split'
import { parseBody, z } from '@/lib/validate'

export const dynamic = 'force-dynamic'

const schema = z.object({
  cents: z.number().int().positive().optional(),
  tipCents: z.number().int().min(0).max(1_000_000).optional(),
  requestKey: z.string().max(80).optional(),
})

export async function POST(request: Request, { params }: { params: { id: string } }) {
  const auth = await requireUser(request, { phone: true })
  if (!auth.ok) return auth.response
  const parsed = await parseBody(request, schema)
  if (!parsed.ok) return parsed.response
  try {
    return NextResponse.json(await payPart(auth.user.id, params.id, parsed.data))
  } catch (e) {
    if (e instanceof SplitError) return NextResponse.json({ error: e.message, code: e.code, ...e.extra }, { status: e.status })
    throw e
  }
}
