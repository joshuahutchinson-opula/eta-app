// GET /api/bookables/:id/availability?day=YYYY-MM-DD&party=2[&days=3]
// The bookable times (Jamaica time) for each day, with free places; full or
// too-soon times come back available: false (greyed out). Also the price,
// payment and cancellation rule shown before confirming (Spec 3).
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { userIdFromRequest } from '@/lib/auth-server'
import { asRule, availability, priceFor, RULE_LINE } from '@/lib/booking'
import { addJmDays, jmDay } from '@/lib/jm-time'

export const dynamic = 'force-dynamic'

export async function GET(request: Request, { params }: { params: { id: string } }) {
  const q = new URL(request.url).searchParams
  const day = /^\d{4}-\d{2}-\d{2}$/.test(q.get('day') ?? '') ? q.get('day')! : jmDay()
  const party = Math.max(1, Math.min(60, Number(q.get('party') ?? 2) || 2))
  const n = Math.max(1, Math.min(14, Number(q.get('days') ?? 1) || 1))
  const b = await prisma.bookable.findUnique({ where: { id: params.id } })
  if (!b || !b.active) return NextResponse.json({ error: 'This can’t be booked on ETA. Call or message them instead.', code: 'NOT_BOOKABLE' }, { status: 404 })
  const days = []
  for (let i = 0; i < n; i++) {
    const d = addJmDays(day, i)
    days.push({ day: d, times: await availability(b.id, d, party) })
  }
  const price = await priceFor(b, party, userIdFromRequest(request) ?? undefined)
  const rule = asRule(b.rule)
  return NextResponse.json({
    bookable: { id: b.id, name: b.name, kind: b.kind, partyMin: b.partyMin, partyMax: b.partyMax, confirmMode: b.confirmMode },
    timezone: 'America/Jamaica', days, price, rule, ruleLine: RULE_LINE[rule],
  })
}
