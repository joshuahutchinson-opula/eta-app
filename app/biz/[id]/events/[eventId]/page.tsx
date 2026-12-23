'use client'

// Managing one event (Spec 5): live sales by type, ticket types (add, end
// early), promo codes, the guest list, changes (a big change offers every
// guest a refund for 7 days), cancelling (everyone refunded in full), and
// asking for part of the ticket money early. Money only with see_money.
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { errorText } from '@/lib/errors'
import { apiJson, field, label, money, type Business } from '../../../biz-client'

interface Sales {
  sales: { byType: { id: string; name: string; kind: string; priceCents: number; quantity: number; sold: number; takenCents: number; endedAt: string | null }[]; takenCents: number; refunded: number; guestList: number; sources: Record<string, number>; promoCodes: { code: string; uses: number; maxUses: number | null }[]; checkedIn: number; tickets: number }
  payout: { grossCents: number; feeCents: number; netCents: number; paidEarlyCents: number; payableAt: string; state: string; dueCents: number }
}
const PAYOUT: Record<string, string> = { HELD_UNTIL_EVENT: 'Held by ETA until the event has happened', HOLDING: 'Held for 7 days after the event', DUE: 'Due in the next payout', CANCELLED: 'Cancelled: nothing is paid' }

export default function ManageEvent({ params }: { params: { id: string; eventId: string } }) {
  const base = `/api/biz/${params.id}/events/${params.eventId}`
  const [biz, setBiz] = useState<Business | null>(null)
  const [data, setData] = useState<Sales | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [promo, setPromo] = useState({ code: '', percent: '', maxUses: '' })
  const [guest, setGuest] = useState({ name: '', phone: '' })
  const [change, setChange] = useState({ start: '', venue: '', lineup: '', headlinerOut: false })
  const [early, setEarly] = useState('')
  const can = (p: string) => Boolean(biz?.permissions.includes(p))

  const load = async () => {
    const b = await apiJson<{ business: Business }>(`/api/biz/${params.id}`)
    setBiz(b.business)
    if (b.business.permissions.includes('see_money')) setData(await apiJson<Sales>(`${base}/sales`))
  }
  useEffect(() => { load().catch(e => setMsg(errorText(e, 'en'))) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const run = async (fn: () => Promise<unknown>, ok: string) => { try { await fn(); setMsg(ok); await load() } catch (e) { setMsg(errorText(e, 'en')) } }

  return (
    <main>
      <Link href={`/biz/${params.id}/events`} style={{ color: 'var(--rum-text)', fontWeight: 600 }}>‹ Events</Link>
      <h1 style={{ fontSize: 26, fontWeight: 800, margin: '8px 0 12px' }}>Manage event</h1>
      {msg && <p role="status" className="card" style={{ padding: 12, marginBottom: 12 }}>{msg}</p>}
      <Link className="btn btn-primary" href={`/biz/${params.id}/events/${params.eventId}/door`}>Door mode</Link>

      {data && (
        <section style={{ marginTop: 16 }}>
          <h2 style={{ fontSize: 17, fontWeight: 700 }}>Sales</h2>
          <p style={{ fontSize: 14 }}>{data.sales.tickets} tickets · {data.sales.checkedIn} checked in · {data.sales.refunded} refunded · {data.sales.guestList} on the guest list · {money(data.sales.takenCents)} taken</p>
          {data.sales.byType.map(t => (
            <div key={t.id} className="card" style={{ padding: 12, marginTop: 6, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span><strong>{t.name}</strong> · {money(t.priceCents)}<br /><span style={{ fontSize: 13, color: 'var(--label-secondary)' }}>{t.sold} of {t.quantity} · {money(t.takenCents)}{t.endedAt ? ' · ended' : ''}</span></span>
              {!t.endedAt && <button className="btn" onClick={() => run(() => apiJson(`${base}/types/${t.id}`, { method: 'PATCH', body: { end: true } }), 'Ended.')}>End early</button>}
            </div>
          ))}
          <p style={{ fontSize: 13, color: 'var(--label-secondary)', marginTop: 6 }}>Where buyers came from: {Object.entries(data.sales.sources).map(([k, n]) => `${k} ${n}`).join(' · ') || 'none yet'}</p>
          <h2 style={{ fontSize: 17, fontWeight: 700, marginTop: 16 }}>Getting paid</h2>
          <p style={{ fontSize: 14 }}>{money(data.payout.grossCents)} − ETA’s 5% {money(data.payout.feeCents)} = {money(data.payout.netCents)}{data.payout.paidEarlyCents ? ` · ${money(data.payout.paidEarlyCents)} paid early` : ''}</p>
          <p style={{ fontSize: 13, color: 'var(--label-secondary)' }}>{PAYOUT[data.payout.state]} · payout {new Date(data.payout.payableAt).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'America/Jamaica' })}</p>
          {can('owner') && (
            <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
              <input style={field} inputMode="decimal" placeholder="Early payout, US$ (up to half of sales)" value={early} onChange={e => setEarly(e.target.value)} />
              <button className="btn" onClick={() => run(() => apiJson(`${base}/early-payout`, { body: { amountCents: Math.round(Number(early) * 100) } }), 'Asked. ETA decides case by case.')}>Ask</button>
            </div>
          )}
        </section>
      )}

      {can('edit_listing') && (
        <>
          <h2 style={{ fontSize: 17, fontWeight: 700, marginTop: 20 }}>Promo code</h2>
          <div style={{ display: 'flex', gap: 8 }}>
            <input style={field} placeholder="YAAD10" value={promo.code} onChange={e => setPromo({ ...promo, code: e.target.value.toUpperCase() })} aria-label="Code" />
            <input style={field} inputMode="numeric" placeholder="% off" value={promo.percent} onChange={e => setPromo({ ...promo, percent: e.target.value })} aria-label="Percent off" />
            <input style={field} inputMode="numeric" placeholder="Uses" value={promo.maxUses} onChange={e => setPromo({ ...promo, maxUses: e.target.value })} aria-label="Uses" />
          </div>
          <button className="btn" style={{ marginTop: 8 }} onClick={() => run(() => apiJson(`${base}/promo-codes`, { body: { code: promo.code, percentBps: Math.round(Number(promo.percent) * 100), maxUses: promo.maxUses ? Number(promo.maxUses) : null } }), 'Promo code added.')}>Add code</button>

          <h2 style={{ fontSize: 17, fontWeight: 700, marginTop: 20 }}>Guest list</h2>
          <div style={{ display: 'flex', gap: 8 }}>
            <input style={field} placeholder="Name" value={guest.name} onChange={e => setGuest({ ...guest, name: e.target.value })} aria-label="Guest name" />
            <input style={field} placeholder="+1876…" value={guest.phone} onChange={e => setGuest({ ...guest, phone: e.target.value })} aria-label="Guest phone" />
          </div>
          <button className="btn" style={{ marginTop: 8 }} onClick={() => run(() => apiJson(`${base}/guest-list`, { body: { name: guest.name, phone: guest.phone || null } }), 'On the guest list.')}>Add guest</button>

          <h2 style={{ fontSize: 17, fontWeight: 700, marginTop: 20 }}>Change the event</h2>
          <p style={{ fontSize: 13, color: 'var(--label-secondary)' }}>A new date, a new venue or the headliner pulling out lets every guest get a refund within 7 days. A start moved by an hour or less, or a lineup addition, is only a notice.</p>
          <label style={label}>New start (Jamaica time)</label><input style={field} type="datetime-local" value={change.start} onChange={e => setChange({ ...change, start: e.target.value })} />
          <label style={label}>New venue</label><input style={field} value={change.venue} onChange={e => setChange({ ...change, venue: e.target.value })} />
          <label style={label}>Add to the lineup</label><input style={field} value={change.lineup} onChange={e => setChange({ ...change, lineup: e.target.value })} />
          <label className="card" style={{ display: 'flex', justifyContent: 'space-between', padding: 12, marginTop: 8 }}><span>The headliner pulled out</span><input type="checkbox" checked={change.headlinerOut} onChange={e => setChange({ ...change, headlinerOut: e.target.checked })} /></label>
          <button className="btn" style={{ marginTop: 8 }} onClick={() => run(() => apiJson(`${base}`, { method: 'PATCH', body: {
            ...(change.start ? { startAt: new Date(`${change.start}:00-05:00`).toISOString() } : {}), ...(change.venue ? { venueName: change.venue } : {}),
            ...(change.lineup ? { lineupAdded: change.lineup } : {}), ...(change.headlinerOut ? { headlinerOut: true } : {}),
          } }), 'Saved. Guests were told.')}>Save change</button>

          <h2 style={{ fontSize: 17, fontWeight: 700, marginTop: 20 }}>Cancel</h2>
          <button className="btn" style={{ color: 'var(--error)' }} onClick={() => { if (window.confirm('Cancel the event? Every guest is refunded in full at once, and you are paid nothing for it.')) run(() => apiJson(`${base}/cancel`, { method: 'POST' }), 'Cancelled. Every guest was refunded.') }}>Cancel event</button>
        </>
      )}
    </main>
  )
}
