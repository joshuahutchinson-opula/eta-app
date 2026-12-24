// components/events/EventDateCard.tsx — an event as a big date card (the
// web Events grid, docs/mockups/redesign/GuestWebEvents.dc.html): the day
// number, weekday and time, the price or Free, the title and the venue.
// Colours cycle through the brand set.
'use client'

import Link from 'next/link'
import Price from '@/components/Price'
import type { EventItem } from '@/lib/events'

const TONES = ['red', 'gold', 'dark', 'green', 'brown', 'blue']
const TZ = { timeZone: 'America/Jamaica' } as const

export default function EventDateCard({ ev, i }: { ev: EventItem; i: number }) {
  const d = new Date(ev.startAt)
  const day = d.toLocaleDateString('en-US', { day: 'numeric', ...TZ })
  const when = `${d.toLocaleDateString('en-US', { weekday: 'short', ...TZ })} · ${d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', ...TZ })}`
  return (
    <Link href={`/events/${ev.id}`} className={`xev-card ${TONES[i % TONES.length]}`}>
      <span className="xev-card-top">
        <b className="num">{day}</b>
        <span className="xev-price">{ev.isFree ? 'Free' : ev.price != null ? <Price usd={ev.price} compact /> : 'Tickets'}</span>
      </span>
      <span className="xev-when">{when}</span>
      <span className="xev-card-t">
        <strong>{ev.title}</strong>
        <small>{ev.venueName}</small>
        {ev.interestedCount ? <small className="xev-going">{ev.interestedCount} going</small> : null}
      </span>
    </Link>
  )
}
