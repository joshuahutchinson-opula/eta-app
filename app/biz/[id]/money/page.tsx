'use client'

// Money (Spec 1 vendor screens): the balance, Held for 7 days (the refund
// window) then Available; weekly payouts every Monday from J$2,000 Available,
// each with its statement (sales, tips, fees, refunds, payout, reference);
// and problems guests reported, to answer within 48 hours.
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { errorText } from '@/lib/errors'
import { apiJson } from '../../biz-client'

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
const dayLabel = (d: string) => new Date(`${d}T12:00:00-05:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'America/Jamaica' })
const usd = (c: number) => `${c < 0 ? '−' : ''}US$${(Math.abs(c) / 100).toFixed(2)}`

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
  const [m, setM] = useState<Money | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  useEffect(() => { apiJson<Money>(`/api/biz/${params.id}/money`).then(setM).catch(e => setMsg(errorText(e, 'en'))) }, [params.id])
  const card = { padding: 12, marginBottom: 8 } as const
  return (
    <main>
      <Link href={`/biz/${params.id}`} style={{ color: 'var(--rum-text)', fontWeight: 600 }}>‹ Today</Link>
      <h1 style={{ fontSize: 26, fontWeight: 800, margin: '8px 0 12px' }}>Money</h1>
      {msg && <p role="alert" className="card" style={card}>{msg}</p>}
      {m && <>
        <section className="card" style={{ padding: 16, marginBottom: 12 }} aria-label="Next payout">
          <div style={{ fontSize: 13, color: 'var(--label-secondary)', fontWeight: 600 }}>Next payout · {dayLabel(m.nextPayout.day)}</div>
          <div className="num-font" style={{ fontSize: 30, fontWeight: 800 }}>{usd(m.nextPayout.cents)}</div>
          <div style={{ fontSize: 14, color: 'var(--label-secondary)' }}>{m.nextPayout.belowMinimum ? `Payouts start from ${usd(m.nextPayout.minimumCents)} (J$2,000); below that it waits for the next Monday.` : 'Paid every Monday to your bank.'}</div>
          {m.balance.totalCents < 0 && <p style={{ fontSize: 13, color: 'var(--error)', marginTop: 6 }}>Refunds took the balance below zero; your next sales fill it first.</p>}
        </section>
        <section className="card" style={{ padding: 16, marginBottom: 12, cursor: 'default' }} aria-label="Coming to you">
          <div style={{ fontSize: 13, color: 'var(--label-secondary)', fontWeight: 600 }}>Coming to you</div>
          <div className="num-font" style={{ fontSize: 22, fontWeight: 800 }}>{usd(m.comingToYou.cents)}</div>
          <div style={{ fontSize: 13, color: 'var(--label-secondary)', marginBottom: 6 }}>Sales wait 7 days (the refund window), then join the next payout.</div>
          {m.comingToYou.byDay.map(d => <div key={d.day} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 14 }}><span>Ready {dayLabel(d.day)}</span><span className="num-font">{usd(d.cents)}</span></div>)}
        </section>
        <section className="card" style={{ padding: 16, marginBottom: 12, cursor: 'default' }} aria-label="Paid out">
          <div style={{ display: 'flex', justifyContent: 'space-between' }}><span style={{ fontWeight: 600 }}>Paid out</span><span className="num-font" style={{ fontWeight: 700 }}>{usd(m.paidOutCents)}</span></div>
          <div style={{ fontSize: 13, color: 'var(--label-secondary)', marginTop: 6 }}>
            This month: sales {usd(m.thisMonth.salesCents)} · ETA fees −{usd(m.thisMonth.feesCents)} · tips {usd(m.thisMonth.tipsCents)} · refunds −{usd(m.thisMonth.refundsCents)}
          </div>
        </section>
        <h2 style={{ fontSize: 17, fontWeight: 700, margin: '18px 0 8px' }}>Monthly statements</h2>
        {[m.thisMonth.month, ...m.statements.map(s => s.month).filter(x => x !== m.thisMonth.month)].map(month => (
          <div key={month} className="card" style={{ ...card, display: 'flex', justifyContent: 'space-between', alignItems: 'center', cursor: 'default' }}>
            <span>{month}{month === m.thisMonth.month ? ' (so far)' : ''}</span>
            <span style={{ display: 'flex', gap: 8 }}>
              <button className="btn btn-tertiary" onClick={() => download(params.id, month, 'pdf')}>PDF</button>
              <button className="btn btn-tertiary" onClick={() => download(params.id, month, 'csv')}>Spreadsheet</button>
            </span>
          </div>
        ))}
        {m.problems.length > 0 && <>
          <h2 style={{ fontSize: 17, fontWeight: 700, margin: '18px 0 8px' }}>Problems reported</h2>
          {m.problems.map(p => <div key={p.id} className="card" style={card}>“{p.note}” · answer within 48 hours, or ETA steps in. Refund from Today’s payments if it’s right.</div>)}
        </>}
        <h2 style={{ fontSize: 17, fontWeight: 700, margin: '18px 0 8px' }}>Payouts</h2>
        {m.payouts.length === 0 && <p style={{ color: 'var(--label-secondary)' }}>No payouts yet.</p>}
        {m.payouts.map(p => (
          <div key={p.id} className="card" style={card}>
            <strong>{usd(p.cents)}</strong> · {p.status === 'PAID' ? `paid ${p.paidAt ? new Date(p.paidAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : ''} · ref ${p.reference}` : `batch ${p.batchDay} · being sent`}
            {p.statement && <div style={{ fontSize: 13, color: 'var(--label-secondary)', marginTop: 6 }}>
              Sales {usd(p.statement.salesCents)} · tips {usd(p.statement.tipsCents)} · ETA fees −{usd(p.statement.feesCents)} · refunds −{usd(p.statement.refundsCents)} = {usd(p.statement.payoutCents)}
            </div>}
          </div>
        ))}
      </>}
    </main>
  )
}
