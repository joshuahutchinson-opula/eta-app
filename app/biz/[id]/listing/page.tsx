'use client'

// The Listing (Spec 7): what guests see. Labels drive smart packages and
// Near you now; name and location changes wait for ETA once approved. The
// checklist shows what's left before the business goes live.
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { uploadPhoto } from '@/lib/api-client'
import { errorText } from '@/lib/errors'
import { apiJson, field, label, type Business } from '../../biz-client'

const LABELS = ['street_food', 'sit_down', 'activity', 'nightlife', 'craft', 'beach_bar', 'rum_bar', 'tour', 'water_sports', 'wellness', 'coffee', 'seafood', 'vegetarian', 'live_music']
const TIMES = ['morning', 'afternoon', 'evening', 'late'] as const
const CHECK_TEXT: Record<string, string> = { photos: 'Add photos', labels: 'Pick your labels', menu_or_prices: 'Add your menu or a price range', hours: 'Set opening hours', owner_id: 'Owner verifies their ID (ETA app → Settings → Privacy)', bank_details: 'Add bank details and TRN', agreement: 'Accept the vendor agreement', licence: 'Upload your licence for ETA to check' }

export default function Listing({ params }: { params: { id: string } }) {
  const [b, setB] = useState<Business | null>(null)
  const [check, setCheck] = useState<{ forApproval: string[]; toGoLive: string[] } | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const load = async () => {
    const [x, c] = await Promise.all([apiJson<{ business: Business }>(`/api/biz/${params.id}`), apiJson<{ forApproval: string[]; toGoLive: string[] }>(`/api/biz/${params.id}/checklist`)])
    setB(x.business); setCheck(c)
  }
  useEffect(() => { load().catch(e => setMsg(errorText(e, 'en'))) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const save = async (patch: Record<string, unknown>) => {
    setMsg(null)
    try {
      const r = await apiJson<{ business: Business; waitingForEta: string[] }>(`/api/biz/${params.id}`, { method: 'PATCH', body: patch })
      setB(r.business)
      setMsg(r.waitingForEta.length ? `Saved. ETA checks ${r.waitingForEta.join(' and ')} changes before they show.` : 'Saved.')
      setCheck(await apiJson(`/api/biz/${params.id}/checklist`))
    } catch (e) { setMsg(errorText(e, 'en')) }
  }
  if (!b) return <main>{msg ?? 'Loading…'}</main>
  const toggle = (list: string[], v: string) => list.includes(v) ? list.filter(x => x !== v) : [...list, v]
  const todo = [...(check?.forApproval ?? []), ...(check?.toGoLive ?? [])]

  return (
    <main>
      <Link href={`/biz/${params.id}`} style={{ color: 'var(--rum-text)', fontWeight: 600 }}>‹ Today</Link>
      <h1 style={{ fontSize: 26, fontWeight: 800, margin: '8px 0 12px' }}>Listing</h1>
      {msg && <p role="status" className="card" style={{ padding: 12, marginBottom: 12 }}>{msg}</p>}
      {b.state !== 'LIVE' && todo.length > 0 && (
        <section className="card" style={{ padding: 16, marginBottom: 16 }}>
          <strong>Before you go live</strong>
          <ul style={{ margin: '8px 0 0 18px', lineHeight: 1.7 }}>{todo.map(t => <li key={t}>{CHECK_TEXT[t] ?? t}</li>)}</ul>
        </section>
      )}
      <label style={label}>Name</label>
      <input style={field} defaultValue={String((b.pendingChanges as { name?: string } | null)?.name ?? b.name)} onBlur={e => e.target.value !== b.name && save({ name: e.target.value })} />
      <label style={label}>Description</label>
      <textarea style={{ ...field, minHeight: 100 }} defaultValue={b.description} onBlur={e => save({ description: e.target.value })} />
      <label style={label}>Photos</label>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {b.images.map(src => <img key={src} src={src} alt="" style={{ width: 88, height: 88, objectFit: 'cover', borderRadius: 10 }} onClick={() => window.confirm('Remove this photo?') && save({ images: b.images.filter(x => x !== src) })} />)}
      </div>
      <input type="file" accept="image/*" style={{ marginTop: 8 }} onChange={async e => { const f = e.target.files?.[0]; if (f) save({ images: [...b.images, await uploadPhoto(f, 'vendors')] }) }} />
      <label style={label}>Labels (every one that fits)</label>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        {LABELS.map(l => <button key={l} className={`chip ${b.labels.includes(l) ? 'active' : ''}`} aria-pressed={b.labels.includes(l)} onClick={() => save({ labels: toggle(b.labels, l) })}>{l.replace(/_/g, ' ')}</button>)}
      </div>
      <label style={label}>Best time of day</label>
      <div style={{ display: 'flex', gap: 6 }}>{TIMES.map(t => <button key={t} className={`chip ${b.bestTimes.includes(t) ? 'active' : ''}`} onClick={() => save({ bestTimes: toggle(b.bestTimes, t) })}>{t}</button>)}</div>
      <label style={label}>A visit takes about (minutes)</label>
      <input style={field} inputMode="numeric" defaultValue={b.visitMinutes ?? ''} onBlur={e => save({ visitMinutes: e.target.value ? Number(e.target.value) : null })} />
      <label style={label}>Price range</label>
      <div style={{ display: 'flex', gap: 6 }}>{['$', '$$', '$$$', '$$$$'].map(p => <button key={p} className={`chip ${b.priceRange === p ? 'active' : ''}`} onClick={() => save({ priceRange: p })}>{p}</button>)}</div>
      <label style={label}>Phone</label>
      <input style={field} defaultValue={b.phone ?? ''} onBlur={e => save({ phone: e.target.value })} />
      <label className="card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: 14, marginTop: 16 }}>
        <span><strong>18+ only</strong><br /><span style={{ fontSize: 13, color: 'var(--label-secondary)' }}>Rum bars and adult-only experiences must turn this on.</span></span>
        <input type="checkbox" checked={b.adultOnly} onChange={e => save({ adultOnly: e.target.checked })} style={{ width: 26, height: 26 }} />
      </label>
      <Link href={`/biz/${params.id}/availability`} className="card" style={{ display: 'block', padding: 14, marginTop: 8, fontWeight: 700 }}>Availability: times, places, payment and cancellation rule ›</Link>
      <label className="card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: 14, marginTop: 8 }}>
        <span><strong>Take reservations</strong></span>
        <input type="checkbox" checked={b.acceptsReservations} onChange={e => save({ acceptsReservations: e.target.checked })} style={{ width: 26, height: 26 }} />
      </label>
    </main>
  )
}
