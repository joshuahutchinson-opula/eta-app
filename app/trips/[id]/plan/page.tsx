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
import Img from '@/components/Img'
import Icon from '@/lib/icons'
import { apiJson } from '@/lib/api-client'
import { useErrorText } from '@/lib/i18n-client'
import { Avatar, Button, Card, EmptyState, StatusTag, useWide } from '@/components/ui'
import { allTrips } from '@/lib/stage-client'
import { townFor } from '@/lib/regions'
import { spotMedia } from '@/lib/spot-media'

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
  const wide = useWide()
  const [dayIdx, setDayIdx] = useState(0)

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

  if (wide) {
    const trip = allTrips().find(x => x.id === id) ?? null
    const days = plan?.days ?? []
    const day = days[Math.min(dayIdx, Math.max(0, days.length - 1))]
    const ideas = [...(plan?.days.flatMap(d => d.ideas) ?? []), ...(plan?.unscheduledIdeas ?? [])].sort((a, b) => (b.likes ?? 0) - (a.likes ?? 0))
    const tone = (it: Item) => it.type === 'ticket' ? 'bad' : it.status === 'REQUESTED' ? 'due' : 'ok'
    const tag = (it: Item) => it.type === 'ticket' ? 'Ticket' : it.status === 'REQUESTED' ? 'Waiting' : it.status === 'WALK_IN' ? 'Pay there' : it.type === 'package' ? 'Package' : 'Booked'
    const short = (d: string) => new Date(`${d}T12:00:00-05:00`)
    return (
      <main className="xe">
        <div className="gw-page">
          <header className="tp-hero">
            <Img src={spotMedia('sevenMile').photo} alt="" width={1600} height={500} sizes="100vw" priority />
            <span className="gd-shade" />
            <div className="tp-hero-t">
              <p className="gd-eyebrow">{trip ? `${short(trip.start).getDate()} – ${short(trip.end).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'America/Jamaica' })} · ${townFor(trip.city).name}${trip.stayName ? ` · stay: ${trip.stayName}` : ''}` : 'Your trip'}</p>
              <h1>{trip ? `${townFor(trip.city).name} trip` : 'The plan'}</h1>
            </div>
            {trip && (
              <div className="tp-crew">
                <span className="tp-faces">{trip.members.slice(0, 5).map(m => <Avatar key={m.name} name={m.name} size={32} />)}</span>
                <b>{trip.members.length > 1 ? `${trip.members.length} in the crew` : 'Just you so far'}</b>
                <Button size="sm" variant="plain" href="/trips">Invite</Button>
              </div>
            )}
          </header>
          {msg && <p role="alert" className="xe-err">{msg}</p>}
          <div className="tp-days">
            <div className="tp-tabs" role="tablist" aria-label="Days">
              {days.map((d, i) => {
                const dt = short(d.day)
                return (
                  <button key={d.day} role="tab" aria-selected={i === dayIdx} className={`tp-tab${i === dayIdx ? ' on' : ''}`} onClick={() => setDayIdx(i)}>
                    <small>{dt.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'America/Jamaica' })}</small>
                    <b className="num">{dt.toLocaleDateString('en-US', { day: 'numeric', timeZone: 'America/Jamaica' })}</b>
                  </button>
                )
              })}
            </div>
            <Button href="/experiences" icon="plus">Add to {day ? short(day.day).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'America/Jamaica' }) : 'the trip'}</Button>
          </div>
          <div className="xe-cols">
            <div className="xe-main">
              <h2 className="xe-h2" style={{ margin: 0 }}>{day ? `${short(day.day).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'America/Jamaica' })}${trip ? `, day ${Math.round((short(day.day).getTime() - short(trip.start).getTime()) / 864e5) + 1}` : ''}` : 'The plan'}</h2>
              {!plan ? <p className="ui-small">Loading the plan…</p> : !day ? <EmptyState icon="calendar" title="No days yet" text="Add dates to the trip and the plan fills in here." /> : (
                <ol className="tp-line">
                  {day.travel.map(it => <li key={it.id}><span className="tp-time num">{clock(it.time)}</span><Card className="tp-item travel"><Icon name="navigate" size={18} /><span className="tp-t"><b>{it.title}</b></span></Card></li>)}
                  {day.booked.length === 0 && day.travel.length === 0 && <li><span className="tp-time" /><Card className="tp-item"><span className="tp-t"><b>Nothing booked yet</b><small>Pick a package or a place and it lands here.</small></span></Card></li>}
                  {day.booked.map(it => (
                    <li key={it.id}>
                      <span className="tp-time num">{clock(it.time)}</span>
                      <Card className="tp-item">
                        <span className="tp-t">
                          <b>{it.title}</b>
                          {it.people.length > 1 && <small>{it.people.join(', ')}</small>}
                          {it.stops && <small>{it.stops.map(st => st.title).join(' → ')}</small>}
                        </span>
                        {it.mine && it.priceCents ? <Price usd={it.priceCents / 100} compact /> : null}
                        <StatusTag tone={tone(it)}>{tag(it)}</StatusTag>
                      </Card>
                    </li>
                  ))}
                </ol>
              )}
            </div>
            <aside className="xe-side">
              <Card pad className="tp-ideas">
                <div className="xe-rev-head"><b>Ideas</b><small className="ui-small">by likes</small></div>
                {ideas.length === 0 ? <p className="ui-small">No ideas yet. Save places and the crew can like them.</p> : ideas.map(i => (
                  <div key={i.id} className="tp-idea">
                    <span className="tp-t"><b>{i.title}</b>{i.likedBy ? <small>{i.likedBy}</small> : null}</span>
                    <button className="ui-btn quiet sm" onClick={() => like(i.id)} aria-label={`Like ${i.title}`}><Icon name="heart" size={13} /> {i.likes ?? 0}</button>
                  </div>
                ))}
              </Card>
            </aside>
          </div>
        </div>
      </main>
    )
  }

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
