'use client'

// Splitting at the table (Spec 4). Everyone at the table opens the same
// split (the person who tapped Split shares this page's link):
//   Pay for what I had: tap what you ordered; shared items split between
//     everyone who taps them; tax and service in proportion.
//   Enter my amount: type what you owe; everyone sees what's left.
//   Split evenly: the total divided by the people chosen.
// Each person adds their own tip and pays from their own wallet. After 20
// minutes, whoever started it pays what's left.
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { apiJson } from '@/lib/api-client'
import { errorText } from '@/lib/errors'

interface Line { index: number; name: string; qty: number; cents: number; pickedBy: string[]; mine: boolean }
interface View {
  id: string; vendor: string; mode: 'ITEMS' | 'AMOUNT' | 'EVEN'; status: string; totalCents: number; paidCents: number; leftCents: number; expiresAt: string
  startedBy: string; isStarter: boolean; taxCents: number; serviceCents: number; lines: Line[]
  people: Array<{ name: string; paid: boolean }>; paid: Array<{ name: string; cents: number; cover: boolean; mine: boolean }>
  myPartCents: number | null; iPaid: boolean
}

const usd = (c: number) => `US$${(c / 100).toFixed(2)}`
const TIPS = [0, 10, 15, 20]

export default function TableSplitPage({ params }: { params: { id: string } }) {
  const [v, setV] = useState<View | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [amount, setAmount] = useState('')
  const [tipPct, setTipPct] = useState(0)
  const [copied, setCopied] = useState(false)
  const load = useCallback(() => apiJson<View>(`/api/pay/split/${params.id}`).then(setV).catch(e => setError(errorText(e, 'en'))), [params.id])
  useEffect(() => {
    void load()
    // Others pay and pick at the same table: keep it fresh.
    const t = setInterval(load, 4000)
    return () => clearInterval(t)
  }, [load])

  const run = async (fn: () => Promise<View>) => {
    setBusy(true); setError(null)
    try { setV(await fn()) } catch (e) { setError(errorText(e, 'en')) } finally { setBusy(false) }
  }
  if (!v) return <main style={{ padding: 20 }}>{error ?? 'Loading…'}</main>

  const toggle = (i: number) => {
    const mine = v.lines.filter(l => l.mine).map(l => l.index)
    const next = mine.includes(i) ? mine.filter(x => x !== i) : [...mine, i]
    void run(() => apiJson<View>(`/api/pay/split/${params.id}/claim`, { method: 'POST', body: { lines: next } }))
  }
  const part = v.mode === 'AMOUNT' ? Math.round(Number(amount || 0) * 100) : v.myPartCents ?? 0
  const tipCents = Math.round((part * tipPct) / 100)
  const pay = () => run(() => apiJson<View>(`/api/pay/split/${params.id}/pay`, { method: 'POST', body: { ...(v.mode === 'AMOUNT' ? { cents: part } : {}), tipCents, requestKey: `split-${params.id}-${Date.now()}` } }))
  const share = async () => {
    const url = window.location.href
    if (navigator.share) { navigator.share({ title: `Split the bill at ${v.vendor}`, url }).catch(() => {}); return }
    await navigator.clipboard?.writeText(url).catch(() => {})
    setCopied(true); setTimeout(() => setCopied(false), 1500)
  }
  const minutesLeft = Math.max(0, Math.ceil((new Date(v.expiresAt).getTime() - Date.now()) / 60_000))
  const unclaimed = v.lines.some(l => l.pickedBy.length === 0)

  return (
    <main style={{ padding: 20, maxWidth: 520, margin: '0 auto' }}>
      <Link href="/pay" style={{ color: 'var(--rum-text)', fontWeight: 600 }}>‹ Pay</Link>
      <h1 style={{ fontSize: 24, fontWeight: 800, margin: '10px 0 4px' }}>Split the bill · {v.vendor}</h1>
      <p style={{ color: 'var(--label-secondary)' }}>
        {v.status === 'CLOSED' ? 'Paid in full.' : <>{usd(v.leftCents)} left of {usd(v.totalCents)}{v.isStarter ? ` · in ${minutesLeft} min you pay what’s left` : ` · started by ${v.startedBy}`}</>}
      </p>
      {v.status === 'OPEN' && <button className="btn btn-tertiary" onClick={share} style={{ margin: '8px 0 12px' }}>{copied ? 'Link copied' : 'Share with the table'}</button>}

      {v.mode === 'ITEMS' && (
        <section aria-label="What I had">
          <h2 style={{ fontSize: 17, fontWeight: 700, margin: '12px 0 8px' }}>Tap what you had</h2>
          {v.lines.map(l => (
            <button key={l.index} className="card" aria-pressed={l.mine} disabled={busy || v.paid.length > 0 || v.status !== 'OPEN'} onClick={() => toggle(l.index)}
              style={{ display: 'flex', width: '100%', justifyContent: 'space-between', padding: 12, marginBottom: 8, border: l.mine ? '2px solid var(--rum)' : undefined, textAlign: 'left' }}>
              <span>{l.qty > 1 ? `${l.qty} × ` : ''}{l.name}{l.pickedBy.length ? <span style={{ display: 'block', fontSize: 12, color: 'var(--label-secondary)' }}>{l.pickedBy.join(', ')}</span> : null}</span>
              <span className="num-font">{usd(l.cents)}</span>
            </button>
          ))}
          {(v.taxCents > 0 || v.serviceCents > 0) && <p style={{ fontSize: 13, color: 'var(--label-secondary)' }}>Tax {usd(v.taxCents)} and service {usd(v.serviceCents)} are shared in proportion to what each person had.</p>}
          {unclaimed && <p style={{ fontSize: 13, color: 'var(--label-secondary)' }}>Everything has to be picked by someone before anyone pays.</p>}
        </section>
      )}

      {v.mode === 'EVEN' && (
        <ul style={{ listStyle: 'none', padding: 0 }}>
          {v.people.map((p, i) => <li key={i} style={{ padding: '6px 0' }}>{p.name} · {p.paid ? 'Paid' : 'Not paid yet'}</li>)}
        </ul>
      )}

      {!v.iPaid && v.status === 'OPEN' && (
        <section className="card" style={{ padding: 14, marginTop: 12, cursor: 'default' }}>
          {v.mode === 'AMOUNT' ? (
            <label style={{ display: 'block', marginBottom: 10 }}>My amount (US$)
              <input inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} placeholder={(v.leftCents / 100).toFixed(2)}
                style={{ display: 'block', width: '100%', padding: 12, borderRadius: 12, border: '1px solid var(--separator)', fontSize: 18, marginTop: 6 }} />
            </label>
          ) : (
            <p style={{ fontSize: 18, fontWeight: 700, marginBottom: 10 }}>My part: {v.myPartCents ? usd(v.myPartCents) : '—'}</p>
          )}
          <div role="radiogroup" aria-label="Tip" style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
            {TIPS.map(p => <button key={p} role="radio" aria-checked={tipPct === p} className={`chip ${tipPct === p ? 'active' : ''}`} onClick={() => setTipPct(p)}>{p ? `${p}%` : 'No tip'}</button>)}
          </div>
          <button className="btn btn-primary" style={{ width: '100%' }} disabled={busy || part <= 0 || (v.mode === 'ITEMS' && unclaimed)} onClick={pay}>
            Pay {usd(part + tipCents)}{tipCents ? ` (tip ${usd(tipCents)})` : ''}
          </button>
        </section>
      )}

      {error && <p role="alert" style={{ color: 'var(--error)', marginTop: 10 }}>{error}</p>}
      {v.paid.length > 0 && (
        <section style={{ marginTop: 16 }}>
          <h2 style={{ fontSize: 17, fontWeight: 700, marginBottom: 6 }}>Paid</h2>
          {v.paid.map((p, i) => <p key={i} style={{ fontSize: 14 }}>{p.mine ? 'You' : p.name} · {usd(p.cents)}{p.cover ? ' (the rest)' : ''}</p>)}
        </section>
      )}
    </main>
  )
}
