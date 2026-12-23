// POST   { amountCents } or { items: [{ menuItemId, qty }], taxCents?, serviceCents? } — Make a bill:
//        set before showing the QR; the guest sees it and only confirms.
// DELETE { billId } — cancel an unpaid bill.
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireBusiness } from '@/lib/biz'
import { makeBill } from '@/lib/biz-pay'
import { bizError } from '@/lib/biz-route'
import { comingSoon, paymentsLive } from '@/lib/flags'
import { parseBody, z } from '@/lib/validate'

export const dynamic = 'force-dynamic'

const schema = z.object({
  amountCents: z.number().int().positive().optional(),
  items: z.array(z.object({ menuItemId: z.string().min(1), qty: z.number().int().min(1).max(99) })).max(50).optional(),
  note: z.string().trim().max(120).optional(),
  // Tax and service charge on an itemised bill (shared in proportion when the table splits it).
  taxCents: z.number().int().min(0).max(1_000_000).optional(),
  serviceCents: z.number().int().min(0).max(1_000_000).optional(),
}).refine(b => b.amountCents || b.items?.length, 'Enter an amount or pick items')

export async function POST(request: Request, { params }: { params: { id: string } }) {
  const a = await requireBusiness(request, params.id, 'take_payments')
  if (!a.ok) return a.response
  if (!paymentsLive()) return comingSoon()
  const parsed = await parseBody(request, schema)
  if (!parsed.ok) return parsed.response
  try {
    const bill = await makeBill(params.id, a.user.id, parsed.data)
    return NextResponse.json({ bill: { id: bill.id, amountCents: bill.amountCents, items: bill.items, taxCents: bill.taxCents, serviceCents: bill.serviceCents, note: bill.note } }, { status: 201 })
  } catch (e) {
    return bizError(e)
  }
}

export async function DELETE(request: Request, { params }: { params: { id: string } }) {
  const a = await requireBusiness(request, params.id, 'take_payments')
  if (!a.ok) return a.response
  const parsed = await parseBody(request, z.object({ billId: z.string().min(1) }))
  if (!parsed.ok) return parsed.response
  const done = await prisma.bill.updateMany({ where: { id: parsed.data.billId, vendorId: params.id, status: 'OPEN' }, data: { status: 'CANCELLED' } })
  return NextResponse.json({ cancelled: done.count > 0 })
}
