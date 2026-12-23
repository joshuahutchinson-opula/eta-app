// lib/statements.ts — the vendor's monthly statement (Spec 7 "Statements and
// tax"): sales, ETA's fees (their own line, for the vendor's tax return),
// tips, refunds and payouts, from the same ledger lines as the Money screen,
// so the two always match to the cent. Kept in the app as a PDF and a
// spreadsheet (CSV), and emailed to the owners on the 1st.
import { prisma } from '@/lib/prisma'
import { ACC } from '@/lib/ledger'
import { addJmDays, jmAt, jmDay, jmParts } from '@/lib/jm-time'
import { formatCents } from '@/lib/money'
import { textPdf } from '@/lib/pdf'
import { send, statementEmail } from '@/lib/email'
import { notifyUser } from '@/lib/notify'
import { absoluteUrl } from '@/lib/site-url'

export interface StatementRow { at: string; type: string; description: string; cents: number }
export interface MonthStatement {
  vendorId: string
  month: string
  openingCents: number
  /** Gross sales before ETA's fee. */
  salesCents: number
  tipsCents: number
  feesCents: number
  /** What refunds took back from the business (its share and tips). */
  refundsCents: number
  payoutsCents: number
  /** Anything else (adjustments). */
  otherCents: number
  closingCents: number
  rows: StatementRow[]
}

const TYPE: Record<string, string> = { share: 'Sale', tip: 'Tip', refund_share: 'Refund', refund_tip: 'Refund (tip)', payout: 'Payout' }

export function monthBounds(month: string): { from: Date; to: Date } {
  const first = `${month}-01`
  const [y, m] = month.split('-').map(Number)
  const next = `${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, '0')}-01`
  return { from: jmAt(first, '00:00'), to: jmAt(next, '00:00') }
}

export const monthOf = (at: Date = new Date()) => jmDay(at).slice(0, 7)

/** A month's statement from the ledger. */
export async function monthStatement(vendorId: string, month: string): Promise<MonthStatement> {
  const account = ACC.vendor(vendorId)
  const { from, to } = monthBounds(month)
  const [opening, lines] = await Promise.all([
    prisma.moneyLine.aggregate({ where: { account, createdAt: { lt: from } }, _sum: { cents: true } }),
    prisma.moneyLine.findMany({ where: { account, createdAt: { gte: from, lt: to } }, orderBy: { createdAt: 'asc' } }),
  ])
  const sum = (kinds: string[]) => lines.filter(l => kinds.includes(l.kind)).reduce((n, l) => n + l.cents, 0)
  const saleTx = Array.from(new Set(lines.filter(l => l.kind === 'share').map(l => l.transactionId).filter((x): x is string => Boolean(x))))
  const fees = saleTx.length ? (await prisma.moneyLine.aggregate({ where: { account: ACC.fees, kind: 'fee', transactionId: { in: saleTx } }, _sum: { cents: true } }))._sum.cents ?? 0 : 0
  const net = lines.reduce((n, l) => n + l.cents, 0)
  const shares = sum(['share'])
  const tips = sum(['tip'])
  const refunds = -sum(['refund_share', 'refund_tip'])
  const payouts = -sum(['payout'])
  const txs = await prisma.transaction.findMany({ where: { id: { in: Array.from(new Set(lines.map(l => l.transactionId).filter((x): x is string => Boolean(x)))) } }, select: { id: true, description: true } })
  const desc = new Map(txs.map(t => [t.id, t.description ?? '']))
  const payoutRefs = await prisma.payout.findMany({ where: { id: { in: lines.map(l => l.payoutId).filter((x): x is string => Boolean(x)) } }, select: { id: true, reference: true } })
  const ref = new Map(payoutRefs.map(p => [p.id, p.reference ?? '']))
  const rows: StatementRow[] = lines.map(l => ({
    at: jmDay(l.createdAt),
    type: TYPE[l.kind] ?? 'Adjustment',
    description: l.payoutId ? `Bank transfer ${ref.get(l.payoutId) ?? ''}`.trim() : (l.transactionId ? desc.get(l.transactionId) ?? '' : ''),
    cents: l.cents,
  }))
  return {
    vendorId, month,
    openingCents: opening._sum.cents ?? 0,
    salesCents: shares + fees, tipsCents: tips, feesCents: fees, refundsCents: refunds, payoutsCents: payouts,
    otherCents: net - (shares + tips - refunds - payouts),
    closingCents: (opening._sum.cents ?? 0) + net,
    rows,
  }
}

const money = (c: number) => (c / 100).toFixed(2)
const csvCell = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)

/** The spreadsheet: the summary, then every line (US dollars). */
export function statementCsv(s: MonthStatement, vendorName: string): string {
  const out = [
    ['ETA statement', vendorName, s.month],
    [],
    ['Opening balance', money(s.openingCents)],
    ['Sales', money(s.salesCents)],
    ['ETA fees', money(-s.feesCents)],
    ['Tips', money(s.tipsCents)],
    ['Refunds', money(-s.refundsCents)],
    ['Payouts', money(-s.payoutsCents)],
    ...(s.otherCents ? [['Adjustments', money(s.otherCents)]] : []),
    ['Closing balance', money(s.closingCents)],
    [],
    ['Date', 'Type', 'Description', 'Amount (USD)'],
    ...s.rows.map(r => [r.at, r.type, r.description, money(r.cents)]),
  ]
  return out.map(r => r.map(c => csvCell(String(c))).join(',')).join('\n') + '\n'
}

export function statementPdf(s: MonthStatement, vendorName: string): Buffer {
  const row = (k: string, c: number) => ({ text: `${k.padEnd(24, ' ')} ${formatCents(c, 'USD')}` })
  return textPdf([
    { text: 'ETA', bold: true, size: 18 },
    { text: `${vendorName}: statement for ${s.month}`, bold: true, size: 13, gapBefore: 6 },
    row('Opening balance', s.openingCents),
    row('Sales', s.salesCents),
    row('ETA fees', -s.feesCents),
    row('Tips', s.tipsCents),
    row('Refunds', -s.refundsCents),
    row('Payouts', -s.payoutsCents),
    ...(s.otherCents ? [row('Adjustments', s.otherCents)] : []),
    { ...row('Closing balance', s.closingCents), bold: true },
    { text: 'Date        Type            Amount      Description', bold: true, gapBefore: 10 },
    ...s.rows.map(r => ({ text: `${r.at}  ${r.type.padEnd(14, ' ')}  ${formatCents(r.cents, 'USD').padStart(10, ' ')}  ${r.description}`.slice(0, 110) })),
    { text: 'ETA’s fee is shown as its own line for your tax return. ETA doesn’t file taxes for businesses.', size: 8, gapBefore: 12 },
  ], `${vendorName} ${s.month}`)
}

/** Builds and keeps a month's statement (once the month is over it doesn't change). */
export async function saveStatement(vendorId: string, month: string) {
  const v = await prisma.vendor.findUniqueOrThrow({ where: { id: vendorId }, select: { name: true } })
  const s = await monthStatement(vendorId, month)
  const csv = statementCsv(s, v.name)
  return prisma.vendorStatement.upsert({ where: { vendorId_month: { vendorId, month } }, create: { vendorId, month, data: s as never, csv }, update: { data: s as never, csv } })
}

/** Cron, on the 1st (Jamaica): last month's statement for every business with money moving, emailed to the owners once. */
export async function runStatementJobs(at = new Date()) {
  if (jmParts(at).day !== 1) return { sent: 0 }
  const month = monthOf(new Date(jmAt(addJmDays(jmDay(at), -1), '12:00')))
  const { to } = monthBounds(month)
  const accounts = await prisma.moneyLine.groupBy({ by: ['account'], where: { account: { startsWith: 'vendor:' }, createdAt: { lt: to } } })
  let sent = 0
  for (const a of accounts) {
    const vendorId = a.account.slice('vendor:'.length)
    const saved = await saveStatement(vendorId, month)
    const claimed = await prisma.vendorStatement.updateMany({ where: { id: saved.id, sentAt: null }, data: { sentAt: at } })
    if (!claimed.count) continue
    sent++
    const v = await prisma.vendor.findUniqueOrThrow({ where: { id: vendorId }, select: { name: true } })
    const s = saved.data as unknown as MonthStatement
    const owners = await prisma.businessMember.findMany({ where: { vendorId, role: 'OWNER', removedAt: null }, select: { userId: true, user: { select: { email: true } } } })
    const files = [
      { filename: `ETA-${month}.pdf`, content: statementPdf(s, v.name).toString('base64'), contentType: 'application/pdf' },
      { filename: `ETA-${month}.csv`, content: Buffer.from(saved.csv, 'utf8').toString('base64'), contentType: 'text/csv' },
    ]
    const rows: Array<[string, string]> = [['Sales', formatCents(s.salesCents, 'USD')], ['ETA fees', formatCents(-s.feesCents, 'USD')], ['Tips', formatCents(s.tipsCents, 'USD')], ['Refunds', formatCents(-s.refundsCents, 'USD')], ['Payouts', formatCents(-s.payoutsCents, 'USD')], ['Closing balance', formatCents(s.closingCents, 'USD')]]
    for (const o of owners) {
      await send(statementEmail(o.user.email, v.name, month, rows, absoluteUrl(`/biz/${vendorId}/money`), files))
      await notifyUser(o.userId, 'bookings', `statement:${vendorId}:${month}:${o.userId}`, { title: `Your ${month} statement is ready`, body: 'Sales, fees, refunds and payouts. It’s in your email and the business app.', url: `/biz/${vendorId}/money` }, { whatsapp: false }).catch(() => false)
    }
  }
  return { sent }
}
