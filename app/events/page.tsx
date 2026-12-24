// app/events/page.tsx — every event in the selected region, filtered by
// when: tonight, tomorrow, this weekend or all week (Jamaica time).
'use client'

import { useCallback, useEffect, useState } from 'react'
import Dock from '@/components/Dock'
import BackButton from '@/components/BackButton'
import EventCard from '@/components/EventCard'
import ErrorState from '@/components/ErrorState'
import { useRegion } from '@/components/RegionProvider'
import Icon from '@/lib/icons'
import { useLang } from '@/lib/i18n-client'
import { triggerHaptic } from '@/lib/haptics'
import type { EventItem } from '@/lib/events'
import EventDateCard from '@/components/events/EventDateCard'
import { Chip, Chips, EmptyState, ErrorBox, Skeleton, useWide } from '@/components/ui'

// Wide-screen kind filters: matched on the event's words (events carry no category).
const KINDS: Array<{ id: string; label: string; test: (e: EventItem) => boolean }> = [
  { id: 'free', label: 'Free', test: e => e.isFree },
  { id: 'party', label: 'Parties', test: e => /party|dancehall|soca|rave|bass|dj/i.test(`${e.title} ${e.description}`) },
  { id: 'music', label: 'Live music', test: e => /live|band|music|reggae|concert|jazz/i.test(`${e.title} ${e.description}`) },
  { id: 'food', label: 'Food', test: e => /food|fish|jerk|market|bbq|fry|cook/i.test(`${e.title} ${e.description}`) },
  { id: 'family', label: 'Family', test: e => /family|kids|children/i.test(`${e.title} ${e.description}`) },
  { id: 'adult', label: '18+', test: e => /18\+|adults? only/i.test(`${e.title} ${e.description}`) }
]

const WINDOWS = ['tonight', 'tomorrow', 'weekend', 'week'] as const
type Window = (typeof WINDOWS)[number]

export default function AllEventsPage() {
  const { t } = useLang()
  const { city, town, ready } = useRegion()
  const [win, setWin] = useState<Window>('week')
  const [events, setEvents] = useState<EventItem[] | null>(null)
  const [failed, setFailed] = useState(false)
  const wide = useWide()
  const [kind, setKind] = useState<string | null>(null)

  useEffect(() => {
    const w = new URLSearchParams(window.location.search).get('when')
    if (WINDOWS.includes(w as Window)) setWin(w as Window)
  }, [])

  const load = useCallback(async () => {
    setFailed(false)
    setEvents(null)
    try {
      const res = await fetch(`/api/events?city=${city}&window=${win}&limit=60`)
      if (!res.ok) throw new Error()
      const data = await res.json()
      setEvents(Array.isArray(data) ? data : [])
    } catch {
      setFailed(true)
    }
  }, [city, win])

  useEffect(() => { if (ready) load() }, [ready, load])

  const label = (w: Window) => t(`m.events.window.${w}` as 'm.events.window.week')

  if (wide) {
    const kinds = KINDS.filter(k => k.id === 'free' || (events ?? []).some(k.test))
    const k = KINDS.find(x => x.id === kind)
    const shown = (events ?? []).filter(e => !k || k.test(e))
    return (
      <main className="xe">
        <div className="gw-page">
          <div className="xr-head">
            <div>
              <h1 className="xe-h1">Events in {town.name}</h1>
              <p className="xe-line">Parties and happenings from local promoters. Buy in ETA, tickets live on your phone.</p>
            </div>
            <Chips label={t('m.events.eyebrow')}>
              {WINDOWS.map(w => <Chip key={w} on={win === w} onClick={() => setWin(w)}>{label(w)}</Chip>)}
            </Chips>
          </div>
          <div className="xev-kinds">
            <Chips label="Kind">
              <Chip on={!kind} onClick={() => setKind(null)}>All</Chip>
              {kinds.map(x => <Chip key={x.id} on={kind === x.id} onClick={() => setKind(x.id)}>{x.label}</Chip>)}
            </Chips>
          </div>
          {failed ? <ErrorBox onRetry={load} />
            : events === null ? <div className="xev-grid">{[0, 1, 2, 3, 4, 5].map(i => <Skeleton key={i} h={300} r={22} />)}</div>
            : shown.length === 0 ? <EmptyState icon="party" title={t('m.events.windowEmpty', { when: label(win).toLowerCase(), town: town.name })} />
            : <div className="xev-grid">{shown.map((ev, i) => <EventDateCard key={ev.id} ev={ev} i={i} />)}</div>}
        </div>
      </main>
    )
  }

  return (
    <main style={{ minHeight: '100dvh', background: 'var(--system-bg)', paddingBottom: '80px' }}>
      <div style={{ padding: '16px', display: 'flex', alignItems: 'center', gap: '12px' }}>
        <BackButton />
        <div className="section-heading" style={{ flex: 1, minWidth: 0 }}>
          <span className="section-eyebrow">{t('m.events.eyebrow')}</span>
          <h1 className="section-title">{t('m.events.allTitle')}</h1>
        </div>
      </div>
      <div className="horizontal-scroll" role="tablist" style={{ padding: '0 16px 12px', gap: '8px' }}>
        {WINDOWS.map(w => (
          <button key={w} role="tab" aria-selected={win === w} className={`chip ${win === w ? 'active' : ''}`} onClick={() => { triggerHaptic('selection'); setWin(w) }} style={{ flexShrink: 0 }}>
            {label(w)}
          </button>
        ))}
      </div>
      <div style={{ padding: '0 16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
        {failed ? <ErrorState onRetry={load} /> : events === null ? (
          [0, 1, 2].map(i => <div key={i} className="skeleton-card" style={{ height: '220px' }}><div className="skeleton-image" style={{ height: '100%' }} /></div>)
        ) : events.length === 0 ? (
          <div className="empty-state">
            <Icon name="party" size={32} style={{ color: 'var(--label-tertiary)' }} />
            <p style={{ fontSize: '17px', fontWeight: 600, color: 'var(--label-primary)' }}>{t('m.events.windowEmpty', { when: label(win).toLowerCase(), town: town.name })}</p>
          </div>
        ) : events.map(ev => <EventCard key={ev.id} ev={ev} width="100%" />)}
      </div>
      <Dock />
    </main>
  )
}
