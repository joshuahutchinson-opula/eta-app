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
import { Avatar, Button, Card, Chip, StatusTag, useWide } from '@/components/ui'
import Icon from '@/lib/icons'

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
  const wide = useWide()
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

  if (wide) {
    const modeLabel = v.mode === 'ITEMS' ? 'Tap what you had' : v.mode === 'EVEN' ? 'Split evenly' : 'Enter your amount'
    const paidNames = new Set(v.paid.map(p => p.name))
    return (
      <main className="xe">
        <div className="gw-page">
          <div className="sp-grid">
            <Card pad className="sp-main">
              <p className="wh-eyebrow">Split the bill · {v.vendor}</p>
              <h1 className="xe-h1" style={{ margin: '4px 0' }}>{modeLabel}</h1>
              <p className="xe-line">
                {v.status === 'CLOSED' ? 'Paid in full.' : <>{usd(v.leftCents)} left of {usd(v.totalCents)} · {v.isStarter ? `in ${minutesLeft} min you pay what’s left` : `${v.startedBy} started the split`}{v.mode === 'ITEMS' ? '. Shared items split between everyone who had them.' : ''}</>}
              </p>
              {v.status === 'OPEN' && <div><Button size="sm" variant="outline" icon="share" onClick={share}>{copied ? 'Link copied' : 'Share with the table'}</Button></div>}
              {v.mode === 'ITEMS' && (
                <div className="sp-lines" aria-label="What I had">
                  {v.lines.map(l => (
                    <button key={l.index} className={`sp-line${l.mine ? ' on' : ''}`} aria-pressed={l.mine} disabled={busy || v.paid.length > 0 || v.status !== 'OPEN'} onClick={() => toggle(l.index)}>
                      <span className="sp-box">{l.mine && <Icon name="check" size={14} />}</span>
                      <span className="tp-t"><b>{l.name}{l.qty > 1 ? ` ×${l.qty}` : ''}</b><small>{l.pickedBy.length ? `With ${l.pickedBy.join(', ')}` : 'Nobody yet'}</small></span>
                      <b className="sp-amt">{usd(l.cents)}</b>
                    </button>
                  ))}
                  {(v.taxCents > 0 || v.serviceCents > 0) && <p className="ui-small">Tax {usd(v.taxCents)} and service {usd(v.serviceCents)} are shared in proportion to what each person had.</p>}
                  {unclaimed && <p className="ui-small">Everything has to be picked by someone before anyone pays.</p>}
                </div>
              )}
              {v.mode === 'AMOUNT' && !v.iPaid && v.status === 'OPEN' && (
                <label className="sp-amount">My amount (US$)
                  <input inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} placeholder={(v.leftCents / 100).toFixed(2)} className="ui-input" />
                </label>
              )}
            </Card>
            <Card pad className="sp-side">
              <b className="sp-h">Your share</b>
              <div className="tk-line"><span>{v.mode === 'ITEMS' ? 'Your items' : 'Your part'}</span><b>{part ? usd(part) : '—'}</b></div>
              {!v.iPaid && v.status === 'OPEN' && (
                <div className="ui-hstack" role="radiogroup" aria-label="Tip" style={{ flexWrap: 'wrap' }}>
                  {TIPS.map(p => <Chip key={p} size="sm" on={tipPct === p} onClick={() => setTipPct(p)}>{p ? `${p}%` : 'No tip'}</Chip>)}
                </div>
              )}
              {tipCents > 0 && <div className="tk-line"><span>Tip {tipPct}%</span><b>{usd(tipCents)}</b></div>}
              <div className="tk-line tk-total"><span>From your wallet</span><b>{usd(part + tipCents)}</b></div>
              {v.iPaid ? <StatusTag tone="ok" icon="check">You’ve paid</StatusTag> : v.status === 'OPEN' && (
                <Button size="lg" disabled={busy || part <= 0 || (v.mode === 'ITEMS' && unclaimed)} onClick={pay}>Pay {usd(part + tipCents)}</Button>
              )}
              {v.status === 'OPEN' && <p className="ui-small wl-c">{v.isStarter ? `You cover anything unpaid in ${minutesLeft} min` : `${v.startedBy} covers anything unpaid in ${minutesLeft} min`}</p>}
              {error && <p role="alert" className="ui-small" style={{ color: 'var(--bad-ink)' }}>{error}</p>}
              {(v.people.length > 0 || v.paid.length > 0) && <div className="sp-people">
                {v.people.map((p, i) => (
                  <div key={i} className="sp-person">
                    <Avatar name={p.name} size={28} />
                    <span>{p.name}</span>
                    <StatusTag tone={p.paid || paidNames.has(p.name) ? 'ok' : 'dark'}>{p.paid || paidNames.has(p.name) ? 'Paid' : 'Not yet'}</StatusTag>
                  </div>
                ))}
                {v.paid.filter(p => !v.people.some(x => x.name === p.name)).map((p, i) => (
                  <div key={`p${i}`} className="sp-person"><Avatar name={p.mine ? 'You' : p.name} size={28} /><span>{p.mine ? 'You' : p.name}</span><StatusTag tone="ok">{usd(p.cents)}{p.cover ? ' · the rest' : ''}</StatusTag></div>
                ))}
              </div>}
            </Card>
          </div>
        </div>
      </main>
    )
  }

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
