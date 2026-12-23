// app/trips/[id]/plan/page.tsx — the trip's plan (Spec 4): day by day,
// what's booked in time order (a smart package is one group with its
// stops), the crew's ideas by likes, and travel. Others' bookings show
// without a price. Kept on the phone so today's plan works offline.
'use client'

import { useCallback, useEffect, useState } from 'react'
import { useParams } from 'next/navigation'
import Link from 'next/link'
import BackButton from '@/components/BackButton'
import Price from '@/components/Price'
import Icon from '@/lib/icons'
import { apiJson } from '@/lib/api-client'
import { useErrorText } from '@/lib/i18n-client'

interface Item { type: 'booking' | 'ticket' | 'idea' | 'travel' | 'package'; id: string; day: string; time: string | null; title: string; people: string[]; mine: boolean; priceCents?: number; status?: string; likes?: number; likedBy?: string; stops?: Item[] }
interface Plan { tripId: string; state: string; days: { day: string; booked: Item[]; ideas: Item[]; travel: Item[] }[]; unscheduledIdeas: Item[] }

const dayLabel = (d: string) => new Date(`${d}T12:00:00-05:00`).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric', timeZone: 'America/Jamaica' })
const clock = (t: string | null) => { if (!t) return ''; const [h, m] = t.split(':').map(Number); return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}` }

export default function TripPlan() {
  const { id } = useParams<{ id: string }>()
  const errorText = useErrorText()
  const [plan, setPlan] = useState<Plan | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const key = `eta_plan_${id}`

  const load = useCallback(async () => {
    try {
      const p = await apiJson<Plan>(`/api/travel-trips/${id}/plan`)
      setPlan(p)
      try { localStorage.setItem(key, JSON.stringify(p)) } catch {}
    } catch (e) {
      const cached = localStorage.getItem(key)
      if (cached) setPlan(JSON.parse(cached))
      else setMsg(errorText(e))
    }
  }, [id, key, errorText])
  useEffect(() => { load(); const i = setInterval(load, 15_000); return () => clearInterval(i) }, [load])

  const like = async (stopId: string) => { await apiJson(`/api/travel-trips/ideas/${stopId}/like`, { method: 'POST' }).catch(e => setMsg(errorText(e))); load() }

  const row = (it: Item, inner = false) => (
    <div key={it.id} className={inner ? '' : 'card'} style={{ padding: inner ? '6px 0 6px 12px' : 12, marginBottom: inner ? 0 : 8, borderLeft: inner ? '2px solid var(--separator)' : undefined }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
        <span>
          <span style={{ fontSize: 13, color: 'var(--label-secondary)' }}>{clock(it.time)}{it.type === 'package' ? ' · Package' : it.type === 'ticket' ? ' · Ticket' : ''}</span><br />
          <strong>{it.title}</strong>
          {it.status && it.status !== 'CONFIRMED' && <span style={{ fontSize: 12, color: 'var(--label-secondary)' }}> · {it.status === 'REQUESTED' ? 'waiting for the vendor' : it.status === 'WALK_IN' ? 'pay there' : it.status.toLowerCase()}</span>}
          {it.people.length > 1 && <><br /><span style={{ fontSize: 12, color: 'var(--label-secondary)' }}>{it.people.join(', ')}</span></>}
        </span>
        {it.mine && it.priceCents ? <Price usd={it.priceCents / 100} compact /> : null}
      </div>
      {it.stops && <div style={{ marginTop: 6 }}>{it.stops.map(s => row(s, true))}</div>}
    </div>
  )

  return (
    <main style={{ minHeight: '100dvh', padding: '16px 16px 40px', background: 'var(--system-bg)' }}>
      <BackButton fallback="/trips" />
      <h1 style={{ fontSize: 26, fontWeight: 800, margin: '40px 0 12px' }}>The plan</h1>
      {msg && <p role="alert" className="card" style={{ padding: 12 }}>{msg}</p>}
      {plan?.days.map(d => (
        <section key={d.day} style={{ marginBottom: 18 }}>
          <h2 style={{ fontSize: 17, fontWeight: 700, marginBottom: 8 }}>{dayLabel(d.day)}</h2>
          {d.travel.map(t => <p key={t.id} style={{ fontSize: 14, marginBottom: 6 }}><Icon name="navigate" size={13} /> {t.title}{t.time ? ` · ${clock(t.time)}` : ''}</p>)}
          {d.booked.length === 0 && <p style={{ fontSize: 14, color: 'var(--label-secondary)' }}>Nothing booked yet.</p>}
          {d.booked.map(it => row(it))}
          {d.ideas.map(i => (
            <div key={i.id} className="card" style={{ padding: 12, marginBottom: 6, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span><span style={{ fontSize: 13, color: 'var(--label-secondary)' }}>Idea</span><br /><strong>{i.title}</strong>{i.likedBy ? <><br /><span style={{ fontSize: 12 }}>{i.likedBy}</span></> : null}</span>
              <button className="chip" onClick={() => like(i.id)}><Icon name="heart" size={13} /> {i.likes ?? 0}</button>
            </div>
          ))}
        </section>
      ))}
      {plan && plan.unscheduledIdeas.length > 0 && (
        <section>
          <h2 style={{ fontSize: 17, fontWeight: 700, marginBottom: 8 }}>Ideas, any day</h2>
          {plan.unscheduledIdeas.map(i => (
            <div key={i.id} className="card" style={{ padding: 12, marginBottom: 6, display: 'flex', justifyContent: 'space-between' }}>
              <strong>{i.title}</strong><button className="chip" onClick={() => like(i.id)}><Icon name="heart" size={13} /> {i.likes ?? 0}</button>
            </div>
          ))}
        </section>
      )}
      <Link href="/experiences" className="btn btn-secondary" style={{ width: '100%', marginTop: 12, textDecoration: 'none' }}>Find a package for a day</Link>
    </main>
  )
}
