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
}
const usd = (c: number) => `${c < 0 ? '−' : ''}US$${(Math.abs(c) / 100).toFixed(2)}`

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
        <section className="card" style={{ padding: 16, marginBottom: 16 }} aria-label="Balance">
          <div style={{ fontSize: 13, color: 'var(--label-secondary)', fontWeight: 600 }}>Available</div>
          <div className="num-font" style={{ fontSize: 30, fontWeight: 800 }}>{usd(m.balance.availableCents)}</div>
          <div style={{ fontSize: 14, color: 'var(--label-secondary)' }}>Held {usd(m.balance.heldCents)} · sales are held 7 days (the refund window), then become available. Payouts go out every Monday from J$2,000 available.</div>
          {m.balance.totalCents < 0 && <p style={{ fontSize: 13, color: 'var(--error)', marginTop: 6 }}>Refunds took the balance below zero; your next sales fill it first.</p>}
        </section>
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
