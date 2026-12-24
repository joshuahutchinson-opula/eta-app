// Deals (redesign "Deals and rewards"): the business's own flash deals.
// GET  — live deals and those that ended in the last 30 days, each with how
//        many guests claimed it and how many used it (owner or manager).
// POST { deal, expires } — drop a new deal; nearby guests and anyone who
//        saved the business hear about it (same as /api/flashdeals).
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireBusiness } from '@/lib/biz'
import { notifyFlashDeal } from '@/lib/alerts'
import { parseBody, text, z } from '@/lib/validate'

export const dynamic = 'force-dynamic'

const DAY = 86400000

export async function GET(request: Request, { params }: { params: { id: string } }) {
  const a = await requireBusiness(request, params.id, 'edit_listing')
  if (!a.ok) return a.response
  const now = Date.now()
  const deals = await prisma.flashDeal.findMany({
    where: { vendorId: params.id, expires: { gt: new Date(now - 30 * DAY) } },
    orderBy: { expires: 'desc' },
    select: { id: true, deal: true, expires: true, createdAt: true, _count: { select: { claims: true } }, claims: { where: { redeemedAt: { not: null } }, select: { id: true } } },
  })
  return NextResponse.json({
    deals: deals.map(d => ({ id: d.id, deal: d.deal, expires: d.expires, createdAt: d.createdAt, live: d.expires.getTime() > now, claimed: d._count.claims, used: d.claims.length })),
  })
}

const schema = z.object({ deal: text(140).min(1), expires: z.string().datetime({ offset: true }) })

export async function POST(request: Request, { params }: { params: { id: string } }) {
  const a = await requireBusiness(request, params.id, 'edit_listing')
  if (!a.ok) return a.response
  const parsed = await parseBody(request, schema)
  if (!parsed.ok) return parsed.response
  const expires = new Date(parsed.data.expires)
  if (expires.getTime() <= Date.now()) return NextResponse.json({ error: 'Pick an end time in the future', code: 'INVALID_BODY' }, { status: 400 })
  if (expires.getTime() > Date.now() + 90 * DAY) return NextResponse.json({ error: 'A deal can run for up to 90 days', code: 'INVALID_BODY' }, { status: 400 })
  const deal = await prisma.flashDeal.create({ data: { vendorId: params.id, deal: parsed.data.deal, expires } })
  await notifyFlashDeal(deal.id).catch(err => console.error('Deal alert failed:', err))
  return NextResponse.json({ deal: { id: deal.id, deal: deal.deal, expires: deal.expires, createdAt: deal.createdAt, live: true, claimed: 0, used: 0 } }, { status: 201 })
}
