'use client'

// Money (Spec 1 vendor screens, redesign "Money", "Web · Money" and
// "Refund"): the next payout (every Monday from J$2,000), what's coming to
// you (sales wait 7 days, the refund window), takings by day, and every
// payment with what you get after ETA's fee. Tap a payment to refund all or
// part of it to the guest's wallet. Statements by month as PDF or
// spreadsheet. Problems guests reported, to answer within 48 hours.
import { useCallback, useEffect, useMemo, useState } from 'react'
import { errorText } from '@/lib/errors'
import { BarChart, Banner, Button, Card, CardHeader, Chip, Chips, EmptyState, ErrorBox, List, ListRow, NoAccess, Segmented, Select, Sheet, SkeletonList, StatTile, StatusTag } from '@/components/ui'
import { apiJson, jmClock, jmDayKey, jmDayLabel, useBiz, useMoney, MoneyField, PageHead } from '../../biz-ui'

interface Statement { salesCents: number; tipsCents: number; feesCents: number; refundsCents: number; payoutCents: number; reference: string | null }
interface Money {
  balance: { totalCents: number; heldCents: number; availableCents: number }
  payouts: Array<{ id: string; batchDay: string; cents: number; status: string; reference: string | null; paidAt: string | null; statement: Statement | null }>
  problems: Array<{ id: string; transactionId: string; note: string; createdAt: string }>
  comingToYou: { cents: number; byDay: Array<{ day: string; cents: number }> }
  nextPayout: { cents: number; day: string; minimumCents: number; belowMinimum: boolean }
  paidOutCents: number
  thisMonth: { month: string; salesCents: number; feesCents: number; tipsCents: number; refundsCents: number; payoutsCents: number; closingCents: number }
  statements: Array<{ month: string; sentAt: string | null }>
}
interface Pay { id: string; type: 'PAYMENT' | 'REFUND'; amountCents: number; tipCents: number; feeCents: number; youGetCents: number; refundedCents: number; guest: string; staff: string | null; how: string; reason: string | null; at: string; clearsAt: string; refundOfId: string | null }

const dayText = (d: string, o: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short' }) => jmDayLabel(`${d}T12:00:00-05:00`, o)
const monthText = (m: string) => new Date(`${m}-15T12:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })
const whenText = (iso: string) => jmDayKey(iso) === jmDayKey() ? jmClock(iso) : jmDayLabel(iso, { weekday: 'short', day: 'numeric' })

/** Statements are behind sign-in: fetched with the session, then saved. */
async function download(vendorId: string, month: string, format: 'pdf' | 'csv') {
  const { authHeaders } = await import('@/lib/api-client')
  const res = await fetch(`/api/biz/${vendorId}/money/statements/${month}?format=${format}`, { headers: authHeaders() })
  if (!res.ok) return
  const url = URL.createObjectURL(await res.blob())
  const a = document.createElement('a')
  a.href = url
  a.download = `ETA-${month}.${format}`
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
}

export default function MoneyScreen({ params }: { params: { id: string } }) {
  const { biz, can } = useBiz()
  const money = useMoney()
  const [m, setM] = useState<Money | null>(null)
  const [pays, setPays] = useState<Pay[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [statements, setStatements] = useState(false)
  const [refund, setRefund] = useState<Pay | null>(null)
  const [filter, setFilter] = useState<'all' | 'coming' | 'cleared' | 'refunds'>('all')
  const [staff, setStaff] = useState('all')

  const load = useCallback(async () => {
    setError(null)
    const [x, p] = await Promise.all([
      apiJson<Money>(`/api/biz/${params.id}/money`),
      apiJson<{ payments: Pay[] }>(`/api/biz/${params.id}/payments?days=28`),
    ])
    setM(x); setPays(p.payments)
  }, [params.id])
  useEffect(() => { if (biz && can('see_money')) load().catch(e => setError(errorText(e, 'en'))) }, [biz, can, load])

  // Takings by day: the last 14 days, and the 14 before for the change.
  const chart = useMemo(() => {
    const today = jmDayKey()
    const keys = Array.from({ length: 28 }, (_, i) => { const d = new Date(`${today}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - 27 + i); return d.toISOString().slice(0, 10) })
    const sum = new Map<string, number>()
    for (const p of pays ?? []) if (p.type === 'PAYMENT') sum.set(jmDayKey(p.at), (sum.get(jmDayKey(p.at)) ?? 0) + p.amountCents)
    const last = keys.slice(14), before = keys.slice(0, 14)
    const total = last.reduce((n, k) => n + (sum.get(k) ?? 0), 0), prev = before.reduce((n, k) => n + (sum.get(k) ?? 0), 0)
    const week = keys.slice(21).reduce((n, k) => n + (sum.get(k) ?? 0), 0)
    const recent = (pays ?? []).filter(p => p.type === 'PAYMENT' && Date.parse(p.at) > Date.now() - 14 * 86400000)
    return {
      last, sum, total, week,
      delta: prev ? Math.round(((total - prev) / prev) * 100) : null,
      average: recent.length ? Math.round(recent.reduce((n, p) => n + p.amountCents, 0) / recent.length) : 0,
    }
  }, [pays])

  if (!biz) return null
  if (!can('see_money')) return <NoAccess />

  const statusOf = (p: Pay): { text: string; tone: 'ok' | 'due' | 'bad' | 'here' } => {
    if (p.type === 'REFUND') return { text: `Refund${p.reason ? ` · ${p.reason}` : ''}`, tone: 'bad' }
    if (p.refundedCents >= p.amountCents) return { text: 'Refunded', tone: 'bad' }
    if (Date.parse(p.clearsAt) > Date.now()) return { text: `Coming · ready ${jmDayLabel(p.clearsAt, { weekday: 'short', day: 'numeric', month: 'short' })}`, tone: 'due' }
    return { text: p.refundedCents ? 'Part refunded' : 'Ready for payout', tone: 'ok' }
  }
  const staffNames = Array.from(new Set((pays ?? []).map(p => p.staff).filter((x): x is string => !!x)))
  const shown = (pays ?? []).filter(p => (filter === 'all' || (filter === 'refunds' ? p.type === 'REFUND' : p.type === 'PAYMENT' && (filter === 'coming') === (Date.parse(p.clearsAt) > Date.now()))) && (staff === 'all' || p.staff === staff))
  const bank = biz.bank ? `To ${biz.bank.bank} ••• ${biz.bank.last4}` : 'Add your bank to be paid'
  const canRefund = (p: Pay) => can('refund') && p.type === 'PAYMENT' && p.refundedCents < p.amountCents
  const open = (p: Pay) => (canRefund(p) ? () => setRefund(p) : undefined)
  const statementsBtn = <Button variant="outline" size="md" icon="download" onClick={() => setStatements(true)}>Statements</Button>
  const bars = (keys: string[], short: boolean) => keys.map((k, i) => ({ label: short ? dayText(k, { weekday: 'narrow' }) : String(Number(k.slice(8))), value: chart.sum.get(k) ?? 0, text: money(chart.sum.get(k) ?? 0), now: i === keys.length - 1 }))

  return (
    <div className="ui-stack" style={{ gap: 18 }}>
      {error && <ErrorBox text={error} onRetry={() => load().catch(e => setError(errorText(e, 'en')))} />}
      {!m && !error && <SkeletonList rows={4} />}
      {m && <>
        {m.problems.length > 0 && (
          <Banner tone="bad" icon="flag">
            <b>{m.problems.length === 1 ? 'A guest reported a problem' : `${m.problems.length} guests reported a problem`}</b> · answer within 48 hours, or ETA steps in.
            {m.problems.map(p => <span key={p.id} style={{ display: 'block' }}>“{p.note}”</span>)}
          </Banner>
        )}

        {/* Phone */}
        <div className="ui-phone-only ui-stack" style={{ gap: 14 }}>
          <div className="ui-between"><h1 className="ui-t1">Money</h1>{statementsBtn}</div>
          <Card pad gold>
            <span className="ui-small">Next payout · {dayText(m.nextPayout.day)}</span>
            <div className="ui-display ui-num">{money(m.nextPayout.cents)}</div>
            <span className="ui-small">{m.nextPayout.belowMinimum ? `Payouts start from ${money(m.nextPayout.minimumCents)}; below that it waits for the next Monday.` : `${bank} · after ETA’s fee`}</span>
          </Card>
          <Card pad>
            <div className="ui-between"><span><span className="ui-t3" style={{ display: 'block' }}>Coming to you</span><span className="ui-small">Waiting out its 7 days</span></span><b className="ui-t2 ui-num">{money(m.comingToYou.cents)}</b></div>
          </Card>
          <Card pad>
            <div className="ui-between"><span className="ui-t3">This week</span><b className="ui-num">{money(chart.week)}</b></div>
            <BarChart label="Takings this week" height={120} bars={bars(chart.last.slice(7), true)} />
          </Card>
          {pays && (pays.length === 0
            ? <EmptyState compact icon="wallet" title="No payments yet" text="Payments show here the moment a guest pays." />
            : <List>{pays.slice(0, 40).map(p => <ListRow key={p.id} title={p.guest} sub={`${whenText(p.at)}${p.staff ? ` · ${p.staff}` : ''}${p.type === 'REFUND' ? ' · refund' : ''}`}
                trail={<b className="ui-num" style={p.type === 'REFUND' ? { color: 'var(--bad-ink)' } : undefined}>{p.type === 'REFUND' ? '−' : ''}{money(p.amountCents)}</b>} chevron={canRefund(p)} onClick={open(p)} />)}</List>)}
        </div>

        {/* Web */}
        <div className="ui-wide-only ui-stack" style={{ gap: 18 }}>
          <PageHead eyebrow="Money" title={`${money(m.nextPayout.cents)} is coming to you`} actions={<>{statementsBtn}{can('owner') && <Button variant="outline" size="md" href={`/biz/${params.id}/settings#bank`}>Bank details</Button>}</>} />
          <div className="biz-cols c-1-1">
            <Card pad="lg" gold>
              <span className="ui-eyebrow">Next payout · {dayText(m.nextPayout.day, { weekday: 'long', day: 'numeric', month: 'long' })}</span>
              <div className="ui-display ui-num" style={{ margin: '6px 0 14px' }}>{money(m.nextPayout.cents)}</div>
              <div className="biz-timeline">
                <div><i /><b>Guest pays</b><span className="ui-small">instant</span></div>
                <div><i /><b>7-day hold</b><span className="ui-small">{money(m.comingToYou.cents)} waiting</span></div>
                <div><i /><b>Paid out</b><span className="ui-small">{dayText(m.nextPayout.day)}{biz.bank ? ` · ${biz.bank.bank} ••${biz.bank.last4.slice(-2)}` : ''}</span></div>
              </div>
              <span className="ui-small">{m.nextPayout.belowMinimum ? `Payouts start from ${money(m.nextPayout.minimumCents)}; below that it waits for the next Monday.` : `Paid every Monday from ${money(m.nextPayout.minimumCents)}. ETA’s fee is shown on each payment.`}</span>
            </Card>
            <Card lift pad>
              <CardHeader title="Last 14 days" sub={`${money(chart.total)}${chart.delta !== null ? ` · ${chart.delta >= 0 ? '+' : ''}${chart.delta}% vs the 14 before` : ''}`} />
              <BarChart label="Takings, last 14 days" height={150} bars={bars(chart.last, false)} />
            </Card>
          </div>
          <div className="ui-grid c4">
            <StatTile lift label="This month" value={money(m.thisMonth.salesCents)} sub={`to ${jmDayLabel(new Date(), { day: 'numeric', month: 'short' })}`} />
            <StatTile lift label="Average bill" value={money(chart.average)} sub="per payment, 14 days" />
            <StatTile lift label="ETA fees" value={money(m.thisMonth.feesCents)} sub="this month" />
            <StatTile lift label="Refunds" value={(pays ?? []).filter(p => p.type === 'REFUND' && p.at.slice(0, 7) === m.thisMonth.month).length} sub={`${money(m.thisMonth.refundsCents)} this month`} />
          </div>
          <Card lift>
            <div className="ui-between" style={{ padding: '16px 20px', flexWrap: 'wrap', gap: 10 }}>
              <b className="ui-t3">Payments</b>
              <span className="ui-hstack">
                <Chips label="Show">{(['all', 'coming', 'cleared', 'refunds'] as const).map(f => <Chip key={f} size="sm" on={filter === f} onClick={() => setFilter(f)}>{{ all: 'All', coming: 'Coming', cleared: 'Ready', refunds: 'Refunds' }[f]}</Chip>)}</Chips>
                {staffNames.length > 1 && <Select label="Staff" value={staff} onChange={e => setStaff(e.target.value)}><option value="all">Staff: all</option>{staffNames.map(s => <option key={s} value={s}>{s}</option>)}</Select>}
              </span>
            </div>
            {shown.length === 0
              ? <EmptyState compact icon="wallet" title="Nothing here" text="Payments from the last 28 days show here." />
              : <table className="biz-table">
                  <thead><tr><th>When</th><th>Guest</th><th>How</th><th>Staff</th><th>Paid</th><th>You get</th><th>Status</th></tr></thead>
                  <tbody>
                    {shown.map(p => {
                      const st = statusOf(p)
                      return (
                        <tr key={p.id} onClick={open(p)} style={canRefund(p) ? { cursor: 'pointer' } : undefined} tabIndex={canRefund(p) ? 0 : undefined} onKeyDown={e => { if (e.key === 'Enter' && canRefund(p)) setRefund(p) }}>
                          <td className="ui-small">{whenText(p.at)}</td><td><b>{p.guest}</b></td><td className="ui-small">{p.how}</td><td className="ui-small">{p.staff ?? '—'}</td>
                          <td><b className="ui-num">{p.type === 'REFUND' ? '−' : ''}{money(p.amountCents)}</b></td><td className="ui-num">{money(p.youGetCents)}</td><td><StatusTag tone={st.tone}>{st.text}</StatusTag></td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>}
          </Card>
          {m.payouts.length > 0 && (
            <Card lift pad>
              <CardHeader title="Payouts" sub={`${money(m.paidOutCents)} paid out so far`} />
              <List>{m.payouts.map(p => <ListRow key={p.id} title={money(p.cents)} sub={p.status === 'PAID' ? `Paid ${p.paidAt ? jmDayLabel(p.paidAt, { day: 'numeric', month: 'short' }) : ''}${p.reference ? ` · ref ${p.reference}` : ''}` : `Batch ${p.batchDay} · being sent`}
                trail={p.statement ? <span className="ui-small">Sales {money(p.statement.salesCents)} · fees −{money(p.statement.feesCents)} · refunds −{money(p.statement.refundsCents)}</span> : undefined} />)}</List>
            </Card>
          )}
        </div>

        <Sheet open={statements} onClose={() => setStatements(false)} title="Statements" sub="Sales, tips, ETA fees, refunds and payouts, by month.">
          <List>
            {[m.thisMonth.month, ...m.statements.map(s => s.month).filter(x => x !== m.thisMonth.month)].map(month => (
              <ListRow key={month} title={`${monthText(month)}${month === m.thisMonth.month ? ' (so far)' : ''}`} trail={<span className="ui-hstack">
                <Button size="sm" variant="quiet" onClick={() => void download(params.id, month, 'pdf')}>PDF</Button>
                <Button size="sm" variant="quiet" onClick={() => void download(params.id, month, 'csv')}>Spreadsheet</Button>
              </span>} />
            ))}
          </List>
        </Sheet>
        <RefundSheet vendorId={params.id} p={refund} onClose={() => setRefund(null)} onDone={() => { setRefund(null); void load() }} />
      </>}
    </div>
  )
}

const REASONS = ['Item not available', 'Order wrong', 'Charged twice', 'Other'] as const

/** Refund all or part of a payment to the guest's ETA Wallet. */
function RefundSheet({ vendorId, p, onClose, onDone }: { vendorId: string; p: Pay | null; onClose: () => void; onDone: () => void }) {
  const money = useMoney()
  const [part, setPart] = useState<'full' | 'part'>('full')
  const [usd, setUsd] = useState<number | null>(null)
  const [reason, setReason] = useState<string>(REASONS[0])
  const [other, setOther] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => { if (p) { setPart('full'); setUsd(null); setReason(REASONS[0]); setOther(''); setError(null) } }, [p])
  if (!p) return null
  const left = p.amountCents - p.refundedCents
  const cents = part === 'full' ? left : Math.min(left, Math.round((usd ?? 0) * 100))
  const first = p.guest.split(' ')[0]
  const go = async () => {
    setBusy(true); setError(null)
    try { await apiJson(`/api/biz/${vendorId}/payments/${p.id}/refund`, { body: { amountCents: cents, reason: reason === 'Other' ? (other.trim() || 'Other') : reason } }); onDone() }
    catch (e) { setError((e as { code?: string }).code === 'COMING_SOON' ? 'Payments start soon. Refunds open with them.' : errorText(e, 'en')) } finally { setBusy(false) }
  }
  return (
    <Sheet open onClose={onClose} title={`Refund ${first}`} sub={`${money(p.amountCents)} · ${p.guest} · ${whenText(p.at)}${p.refundedCents ? ` · ${money(p.refundedCents)} already refunded` : ''}`}
      footer={<Button block variant="danger" loading={busy} disabled={cents <= 0} onClick={() => void go()}>Refund {money(Math.max(0, cents))}</Button>}>
      <div className="ui-stack">
        <Segmented label="How much" value={part} onChange={setPart} options={[{ value: 'full', label: `Full ${money(left)}` }, { value: 'part', label: 'Part' }]} />
        {part === 'part' && <MoneyField label="Amount" usd={usd} onUsd={setUsd} autoFocus hint={`Up to ${money(left)}`} />}
        <div className="ui-stack" style={{ gap: 8 }}>
          <span className="ui-field-label">Reason ({first} sees this)</span>
          <Chips label="Reason">{REASONS.map(r => <Chip key={r} on={reason === r} onClick={() => setReason(r)}>{r}</Chip>)}</Chips>
          {reason === 'Other' && <input className="ui-input" aria-label="Reason" maxLength={200} value={other} onChange={e => setOther(e.target.value)} placeholder="A few words" />}
        </div>
        <p className="ui-small">It goes back to {first}’s ETA Wallet now, and comes out of money still waiting to reach you.</p>
        {error && <p role="alert" className="ui-field-error">{error}</p>}
      </div>
    </Sheet>
  )
}
