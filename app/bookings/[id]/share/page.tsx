'use client'

// Split with crew (Spec 4): who's in, each share, paid or not. A crew member
// pays their share in one tap from their own wallet (topping up if needed);
// when the time is up with shares unpaid, the booker chooses Cover the rest
// or Cancel (everyone who paid gets it all back).
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { apiJson } from '@/lib/api-client'
import { errorText } from '@/lib/errors'

interface Share { userId: string; name: string; cents: number; status: string; kind: string; mine: boolean }
interface View { state: string | null; dueAt: string | null; priceCents: number; paidCents: number; isBooker: boolean; shares: Share[] }

const usd = (c: number) => `US$${(c / 100).toFixed(2)}`
const STATUS: Record<string, string> = { DUE: 'Not paid yet', PAID: 'Paid', CANCELLED: 'Not paid', REFUNDED: 'Refunded' }

export default function SharePage({ params }: { params: { id: string } }) {
  const [v, setV] = useState<View | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [short, setShort] = useState<number | null>(null)
  const load = useCallback(() => apiJson<View>(`/api/bookings/${params.id}/share`).then(setV).catch(e => setError(errorText(e, 'en'))), [params.id])
  useEffect(() => { void load() }, [load])

  const act = async (url: string, body?: unknown) => {
    setBusy(true); setError(null); setShort(null)
    try { setV(await apiJson<View>(url, { method: 'POST', body: body ?? {} })) } catch (e) {
      if ((e as { code?: string }).code === 'WALLET_SHORT') setShort(1)
      setError(errorText(e, 'en'))
    } finally { setBusy(false) }
  }

  if (!v) return <main style={{ padding: 20 }}>{error ?? 'Loading…'}</main>
  const mine = v.shares.find(s => s.mine && s.kind === 'SHARE')
  const deciding = v.isBooker && (v.state === 'DECIDE' || (v.state === 'OPEN' && v.dueAt && new Date(v.dueAt) <= new Date()))
  return (
    <main style={{ padding: 20, maxWidth: 520, margin: '0 auto' }}>
      <Link href="/bookings" style={{ color: 'var(--rum-text)', fontWeight: 600 }}>‹ My bookings</Link>
      <h1 style={{ fontSize: 24, fontWeight: 800, margin: '10px 0 4px' }}>Split with crew</h1>
      <p style={{ color: 'var(--label-secondary)', marginBottom: 14 }}>
        {usd(v.paidCents)} of {usd(v.priceCents)} paid{v.state === 'OPEN' && v.dueAt ? ` · shares due by ${new Date(v.dueAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Jamaica' })}` : ''}
      </p>
      <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
        {v.shares.map(s => (
          <li key={`${s.userId}-${s.kind}`} className="card" style={{ padding: 12, marginBottom: 8, display: 'flex', justifyContent: 'space-between', cursor: 'default' }}>
            <span>{s.mine ? 'You' : s.name}{s.kind === 'COVER' ? ' (covered the rest)' : ''}</span>
            <span><strong className="num-font">{usd(s.cents)}</strong> · {STATUS[s.status] ?? s.status}</span>
          </li>
        ))}
      </ul>
      {error && <p role="alert" style={{ color: 'var(--error)', margin: '10px 0' }}>{error}</p>}
      {short !== null && <Link className="btn btn-secondary" href="/wallet" style={{ display: 'block', textAlign: 'center', marginBottom: 8 }}>Top up your wallet</Link>}
      {mine?.status === 'DUE' && v.state === 'OPEN' && (
        <button className="btn btn-primary" style={{ width: '100%', marginTop: 8 }} disabled={busy} onClick={() => act(`/api/bookings/${params.id}/share`)}>Pay my {usd(mine.cents)} share</button>
      )}
      {deciding && (
        <div className="card" style={{ padding: 14, marginTop: 12, cursor: 'default' }}>
          <p style={{ fontWeight: 700, marginBottom: 6 }}>Not everyone paid</p>
          <p style={{ fontSize: 14, color: 'var(--label-secondary)', marginBottom: 12 }}>Cover the {usd(v.priceCents - v.paidCents)} left from your wallet, or cancel: everyone who paid gets it all back.</p>
          <button className="btn btn-primary" style={{ width: '100%', marginBottom: 8 }} disabled={busy} onClick={() => act(`/api/bookings/${params.id}/split`, { choice: 'COVER' })}>Cover the rest</button>
          <button className="btn btn-secondary" style={{ width: '100%' }} disabled={busy} onClick={() => act(`/api/bookings/${params.id}/split`, { choice: 'CANCEL' })}>Cancel the booking</button>
        </div>
      )}
    </main>
  )
}
