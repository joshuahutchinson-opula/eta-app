'use client'

// The promoter's events (Spec 5): the list, and a new event. A new event is
// checked by ETA before it's published. Door staff only see live events and
// a way into Door mode.
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { errorText } from '@/lib/errors'
import { CITY_CODES } from '@/lib/regions'
import { formatCity } from '@/lib/format'
import { apiJson, field, label, type Business } from '../../biz-client'

interface Row { id: string; title: string; startAt: string; venueName: string; status: string; types?: { id: string; name: string; quantity: number; taken: number }[] }
interface TypeDraft { name: string; kind: 'FREE' | 'PAID' | 'EARLY_BIRD' | 'VIP' | 'TABLE'; price: string; quantity: string; tableSize: string }
const STATUS: Record<string, string> = { DRAFT: 'Draft', IN_REVIEW: 'Being checked by ETA', LIVE: 'Live', CANCELLED: 'Cancelled' }
const when = (iso: string) => new Date(iso).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/Jamaica' })

export default function Events({ params }: { params: { id: string } }) {
  const [biz, setBiz] = useState<Business | null>(null)
  const [events, setEvents] = useState<Row[]>([])
  const [msg, setMsg] = useState<string | null>(null)
  const [form, setForm] = useState<null | { title: string; description: string; venueName: string; city: string; start: string; end: string; photo: string; adultOnly: boolean; refundRule: string; sellBack: boolean; reentry: boolean; qrMode: string; types: TypeDraft[] }>(null)
  const load = async () => {
    const [b, e] = await Promise.all([apiJson<{ business: Business }>(`/api/biz/${params.id}`), apiJson<{ events: Row[] }>(`/api/biz/${params.id}/events`)])
    setBiz(b.business); setEvents(e.events)
  }
  useEffect(() => { load().catch(e => setMsg(errorText(e, 'en'))) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const can = (p: string) => Boolean(biz?.permissions.includes(p))
  const set = (patch: Partial<NonNullable<typeof form>>) => setForm(f => (f ? { ...f, ...patch } : f))
  const setType = (i: number, patch: Partial<TypeDraft>) => setForm(f => (f ? { ...f, types: f.types.map((t, j) => (j === i ? { ...t, ...patch } : t)) } : f))

  const create = async () => {
    if (!form) return
    try {
      // Times are Jamaica time (UTC-5, no daylight saving).
      const at = (v: string) => new Date(`${v}:00-05:00`).toISOString()
      await apiJson(`/api/biz/${params.id}/events`, { body: {
        title: form.title, description: form.description, venueName: form.venueName, city: form.city, startAt: at(form.start), endAt: at(form.end),
        photos: form.photo ? [form.photo] : [], adultOnly: form.adultOnly, refundRule: form.refundRule, sellBack: form.sellBack, reentry: form.reentry, qrMode: form.qrMode,
        types: form.types.map(t => ({ name: t.name, kind: t.kind, priceCents: t.kind === 'FREE' ? 0 : Math.round(Number(t.price) * 100), quantity: Number(t.quantity), tableSize: t.kind === 'TABLE' ? Number(t.tableSize) : null })),
      } })
      setForm(null); setMsg('Sent to ETA to check. It goes live once it’s approved.'); await load()
    } catch (e) { setMsg(errorText(e, 'en')) }
  }

  return (
    <main>
      <Link href={`/biz/${params.id}`} style={{ color: 'var(--rum-text)', fontWeight: 600 }}>‹ Today</Link>
      <h1 style={{ fontSize: 26, fontWeight: 800, margin: '8px 0 12px' }}>Events</h1>
      {msg && <p role="status" className="card" style={{ padding: 12, marginBottom: 12 }}>{msg}</p>}
      {!form && (
        <>
          {events.length === 0 && <p style={{ color: 'var(--label-secondary)' }}>No events yet.</p>}
          {events.map(e => (
            <div key={e.id} className="card" style={{ padding: 14, marginBottom: 8 }}>
              <strong>{e.title}</strong> · {STATUS[e.status] ?? e.status}<br />
              <span style={{ fontSize: 13, color: 'var(--label-secondary)' }}>{when(e.startAt)} · {e.venueName}{e.types ? ` · ${e.types.reduce((n, t) => n + t.taken, 0)} of ${e.types.reduce((n, t) => n + t.quantity, 0)} taken` : ''}</span>
              <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                {e.status === 'LIVE' && <Link className="btn btn-primary" href={`/biz/${params.id}/events/${e.id}/door`}>Door mode</Link>}
                {can('edit_listing') && <Link className="btn" href={`/biz/${params.id}/events/${e.id}`}>Manage</Link>}
              </div>
            </div>
          ))}
          {can('edit_listing') && <button className="btn btn-primary" onClick={() => setForm({ title: '', description: '', venueName: '', city: 'NEGRIL', start: '', end: '', photo: '', adultOnly: false, refundRule: 'NONE', sellBack: true, reentry: false, qrMode: 'FIXED', types: [{ name: 'General', kind: 'PAID', price: '', quantity: '100', tableSize: '' }] })}>New event</button>}
        </>
      )}
      {form && (
        <section>
          <label style={label}>Title</label><input style={field} value={form.title} onChange={e => set({ title: e.target.value })} />
          <label style={label}>Lineup, dress code, what’s included</label><textarea style={{ ...field, minHeight: 90 }} value={form.description} onChange={e => set({ description: e.target.value })} />
          <label style={label}>Venue</label><input style={field} value={form.venueName} onChange={e => set({ venueName: e.target.value })} />
          <label style={label}>Town</label>
          <select style={field} value={form.city} onChange={e => set({ city: e.target.value })}>{CITY_CODES.map(c => <option key={c} value={c}>{formatCity(c)}</option>)}</select>
          <label style={label}>Starts (Jamaica time)</label><input style={field} type="datetime-local" value={form.start} onChange={e => set({ start: e.target.value })} />
          <label style={label}>Ends</label><input style={field} type="datetime-local" value={form.end} onChange={e => set({ end: e.target.value })} />
          <label style={label}>Photo link</label><input style={field} value={form.photo} onChange={e => set({ photo: e.target.value })} placeholder="https://…" />
          <label style={label}>Refund rule</label>
          <select style={field} value={form.refundRule} onChange={e => set({ refundRule: e.target.value })}>
            <option value="NONE">No refunds (unless cancelled or a big change)</option><option value="DAYS_7">Up to 7 days before</option><option value="HOURS_24">Up to 24 hours before</option>
          </select>
          <label style={label}>QR</label>
          <select style={field} value={form.qrMode} onChange={e => set({ qrMode: e.target.value })}>
            <option value="FIXED">Fixed (one scan in; works in Apple and Google Wallet)</option><option value="LIVE">Live (changes every 30 seconds; best over 500 tickets)</option>
          </select>
          {[['adultOnly', '18+ (ID checked at the door)'], ['sellBack', 'Sell back'], ['reentry', 'Re-entry']].map(([k, text]) => (
            <label key={k} className="card" style={{ display: 'flex', justifyContent: 'space-between', padding: 12, marginTop: 8 }}><span>{text}</span><input type="checkbox" checked={Boolean(form[k as 'sellBack'])} onChange={e => set({ [k]: e.target.checked })} /></label>
          ))}
          <h2 style={{ fontSize: 17, fontWeight: 700, margin: '16px 0 4px' }}>Ticket types</h2>
          <p style={{ fontSize: 13, color: 'var(--label-secondary)' }}>The price shown is the price paid: ETA’s 5% comes out of your side.</p>
          {form.types.map((t, i) => (
            <div key={i} className="card" style={{ padding: 12, marginTop: 8 }}>
              <input style={field} value={t.name} onChange={e => setType(i, { name: e.target.value })} aria-label="Type name" />
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', margin: '8px 0' }}>{(['FREE', 'PAID', 'EARLY_BIRD', 'VIP', 'TABLE'] as const).map(k => <button key={k} className={`chip ${t.kind === k ? 'active' : ''}`} onClick={() => setType(i, { kind: k })}>{k.replace('_', ' ').toLowerCase()}</button>)}</div>
              <div style={{ display: 'flex', gap: 8 }}>
                {t.kind !== 'FREE' && <input style={field} inputMode="decimal" placeholder="Price US$" value={t.price} onChange={e => setType(i, { price: e.target.value })} aria-label="Price" />}
                <input style={field} inputMode="numeric" placeholder="How many" value={t.quantity} onChange={e => setType(i, { quantity: e.target.value })} aria-label="How many" />
                {t.kind === 'TABLE' && <input style={field} inputMode="numeric" placeholder="Seats" value={t.tableSize} onChange={e => setType(i, { tableSize: e.target.value })} aria-label="Seats" />}
              </div>
            </div>
          ))}
          <button className="btn" style={{ marginTop: 8 }} onClick={() => set({ types: [...form.types, { name: 'VIP', kind: 'VIP', price: '', quantity: '50', tableSize: '' }] })}>Add a ticket type</button>
          <div style={{ display: 'flex', gap: 8, marginTop: 16 }}>
            <button className="btn btn-primary" onClick={create}>Send to ETA to check</button>
            <button className="btn" onClick={() => setForm(null)}>Back</button>
          </div>
        </section>
      )}
    </main>
  )
}
