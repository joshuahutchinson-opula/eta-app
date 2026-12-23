// GET /api/biz/:id/money/statements/2026-11?format=pdf|csv|json — a monthly
// statement (Spec 7), kept in the app. Owners, and managers the owner lets
// see money. The current month is built live; past months are kept as sent.
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireBusiness } from '@/lib/biz'
import { monthOf, monthStatement, saveStatement, statementCsv, statementPdf, type MonthStatement } from '@/lib/statements'

export const dynamic = 'force-dynamic'

export async function GET(request: Request, { params }: { params: { id: string; month: string } }) {
  const a = await requireBusiness(request, params.id, 'see_money')
  if (!a.ok) return a.response
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(params.month) || params.month > monthOf()) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const v = await prisma.vendor.findUniqueOrThrow({ where: { id: params.id }, select: { name: true } })
  let s: MonthStatement
  if (params.month === monthOf()) s = await monthStatement(params.id, params.month)
  else s = ((await prisma.vendorStatement.findUnique({ where: { vendorId_month: { vendorId: params.id, month: params.month } } })) ?? (await saveStatement(params.id, params.month))).data as unknown as MonthStatement
  const format = new URL(request.url).searchParams.get('format') ?? 'json'
  if (format === 'csv') return new NextResponse(statementCsv(s, v.name), { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="ETA-${params.month}.csv"` } })
  if (format === 'pdf') return new NextResponse(statementPdf(s, v.name), { headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="ETA-${params.month}.pdf"` } })
  return NextResponse.json(s)
}
