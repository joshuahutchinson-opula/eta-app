// GET ?days=14 — Money's payments list (redesign "Money" and "Web · Money"):
// every payment and refund in the last N days (up to 62), newest first,
// each with what the business gets after ETA's fee, who took it, how the
// guest paid and when it clears the hold. Read-only. Owners, and managers
// the owner lets see money.
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireBusiness } from '@/lib/biz'
import { settings } from '@/lib/settings'
import { shortName } from '@/lib/privacy'

export const dynamic = 'force-dynamic'

const DAY = 86_400_000

export async function GET(request: Request, { params }: { params: { id: string } }) {
  const a = await requireBusiness(request, params.id, 'see_money')
  if (!a.ok) return a.response
  const days = Math.min(62, Math.max(1, Number(new URL(request.url).searchParams.get('days')) || 14))
  const since = new Date(Date.now() - days * DAY)
  const rows = await prisma.transaction.findMany({
    where: { vendorId: params.id, type: { in: ['PAYMENT', 'REFUND'] }, status: 'COMPLETED', createdAt: { gte: since } },
    orderBy: { createdAt: 'desc' },
    take: 1000,
    include: { user: { select: { name: true } } },
  })
  const staffIds = Array.from(new Set(rows.map(r => r.staffId).filter((x): x is string => Boolean(x))))
  const staff = staffIds.length ? await prisma.user.findMany({ where: { id: { in: staffIds } }, select: { id: true, name: true } }) : []
  const refunded = new Map<string, number>()
  for (const r of rows) if (r.type === 'REFUND' && r.refundOfId) refunded.set(r.refundOfId, (refunded.get(r.refundOfId) ?? 0) + Math.round(Math.abs(r.amount) * 100))
  const holdDays = (await settings('payouts')).holdDays
  const cents = (c: number | null, f: number) => c ?? Math.round(f * 100)
  return NextResponse.json({
    days,
    holdDays,
    payments: rows.map(r => {
      const amountCents = Math.abs(cents(r.amountCents, r.amount))
      const feeCents = Math.abs(cents(r.feeCents, r.fees))
      return {
        id: r.id,
        type: r.type,
        amountCents,
        tipCents: Math.abs(cents(r.tipCents, r.tip)),
        feeCents,
        youGetCents: r.type === 'REFUND' ? -amountCents : amountCents - feeCents,
        refundedCents: refunded.get(r.id) ?? 0,
        guest: shortName(r.user.name),
        staff: shortName(staff.find(s => s.id === r.staffId)?.name ?? null),
        how: r.bookingId ? 'Booking' : r.billId ? 'Bill' : 'ETA Wallet',
        reason: r.type === 'REFUND' ? r.description : null,
        at: r.createdAt.toISOString(),
        clearsAt: new Date(r.createdAt.getTime() + holdDays * DAY).toISOString(),
        refundOfId: r.refundOfId,
      }
    }),
  })
}
