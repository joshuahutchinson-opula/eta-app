// components/home/WebHome.tsx — Home from 900 px wide
// (docs/mockups/redesign/GuestWebHome.dc.html). Same data as the phone Home,
// laid out for a big screen, top to bottom:
//   ticker (today's deals) → stories → the stage's prompts →
//   hero row: Your Day (or the stage's block) · the live featured place ·
//   two more featured → What's on this week (HomeEvents as a grid) →
//   What are you in the mood for? (four photo tiles) →
//   B.O.N members around you → Photo spots · See it before you go.
// The web top bar (components/ui/GuestTopBar) carries the town, points and
// wallet, so there is no slim bar here, and no Dock.
'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import Img from '@/components/Img'
import SmartVideo from '@/components/SmartVideo'
import Icon from '@/lib/icons'
import { useRegion } from '@/components/RegionProvider'
import { useLabels } from '@/lib/labels'
import { SaveHeart, useOpenLine } from '@/components/home/bits'
import type { FeaturedItem } from '@/lib/home'

interface Mood { id: string; name: string; coverImage: string; description: string }
interface Deal { id: string; deal: string; vendor: { id: string; name: string } }
interface Spot { id: string; name: string; bestTime: string; officialPhoto: string; videos: string[]; city: string }

const MOOD_SUB: Record<string, string> = {
  Party: 'Out Til Sunrise · Rum & Bass', Chill: 'R&R · Hangover Cures', Adventure: 'Water Life · Solo Missions', Romance: 'Golden Hour · Sunset Chaser'
}

export function SectionTop({ eyebrow, title, href, link }: { eyebrow: string; title: string; href?: string; link?: string }) {
  return (
    <div className="wh-head">
      <div><p className="wh-eyebrow">{eyebrow}</p><h2 className="wh-h2">{title}</h2></div>
      {href && link && <Link href={href} className="wh-more">{link} <Icon name="chevronRight" size={14} /></Link>}
    </div>
  )
}

function Ticker({ city }: { city: string }) {
  const [deals, setDeals] = useState<Deal[]>([])
  useEffect(() => {
    let off = false
    fetch(`/api/flashdeals?city=${city}&limit=8`).then(r => (r.ok ? r.json() : [])).then(d => { if (!off) setDeals(Array.isArray(d) ? d : []) }).catch(() => {})
    return () => { off = true }
  }, [city])
  if (!deals.length) return null
  const items = deals.map(d => <Link key={d.id} href={`/vendor/${d.vendor.id}`}>{d.deal} at {d.vendor.name}</Link>)
  return (
    <div className="wh-ticker" aria-label="Deals today">
      <div className="wh-ticker-run">
        {items}{items.map((el, i) => <span key={`b${i}`} aria-hidden>{el.props.children}</span>)}
      </div>
    </div>
  )
}

function PlaceCard({ v, big = false }: { v: FeaturedItem; big?: boolean }) {
  const labels = useLabels()
  const openLine = useOpenLine()
  return (
    <Link href={`/vendor/${v.id}`} className={`wh-hero-card${big ? ' big' : ''}`}>
      {big && v.video ? <SmartVideo src={v.video} poster={v.image} alt={v.name} /> : v.image ? <Img src={v.image} alt={v.name} width={900} height={900} sizes="33vw" /> : null}
      <span className="wh-shade" />
      <span className="wh-tag">{v.whoThere > 0 ? <><span className="live-dot" /> Live now</> : v.promoted ? 'Promoted' : 'Featured'}</span>
      <span className="wh-hero-t">
        <b>{v.name}</b>
        <small>{[v.bon ? '★ B.O.N' : labels.category(v.category), v.neighborhood, openLine(v.open)].filter(Boolean).join(' · ')}</small>
      </span>
    </Link>
  )
}

/** The hero's first column when there is no day planned yet. */
function TodayCard({ town, sunset }: { town: string; sunset: Date }) {
  const now = new Date()
  const date = now.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'America/Jamaica' })
  const set = sunset.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Jamaica' }).toLowerCase()
  return (
    <div className="wh-today">
      <p className="wh-today-eyebrow">Today · {date} <span><Icon name="sun" size={14} /> sunset {set}</span></p>
      <h2>Today in<br />{town}</h2>
      <p className="wh-today-text">Nothing planned yet. Pick a vibe and ETA lines up the day, or add your trip dates and Home counts down with you.</p>
      <div className="wh-today-go">
        <Link href="/experiences" className="ui-btn main lg">Plan my day</Link>
        <Link href="/onboarding?step=dates" className="ui-btn dark lg">Add dates</Link>
      </div>
    </div>
  )
}

export default function WebHome({ stories, day, hasDay, sunset, prompts, featured, moods, events, loading }: {
  stories: React.ReactNode
  hasDay: boolean
  sunset: Date
  day: React.ReactNode
  prompts: React.ReactNode
  featured: FeaturedItem[]
  moods: Mood[]
  events: React.ReactNode
  loading: boolean
}) {
  const { city, town } = useRegion()
  const labels = useLabels()
  const openLine = useOpenLine()
  const [spots, setSpots] = useState<Spot[] | null>(null)
  useEffect(() => {
    let off = false
    setSpots(null)
    fetch(`/api/photospots?city=${city}&limit=6`).then(r => (r.ok ? r.json() : [])).then(d => { if (!off) setSpots(Array.isArray(d) ? d : []) }).catch(() => { if (!off) setSpots([]) })
    return () => { off = true }
  }, [city])

  const [live, ...rest] = featured
  const side = rest.slice(0, 2)
  const bon = [...featured.filter(v => v.bon), ...featured.filter(v => !v.bon)].slice(0, 4)
  const fourMoods = moods.slice(0, 4)

  return (
    <div className="wh">
      <Ticker city={city} />
      {stories}
      {prompts}

      <section className="wh-hero">
        <div className="wh-day">{day}{!hasDay && <TodayCard town={town.name} sunset={sunset} />}</div>
        {loading ? <div className="home-skel wh-hero-card big" aria-hidden /> : live ? <PlaceCard v={live} big /> : <div className="wh-hero-card big wh-empty"><Icon name="mapPin" size={28} /><b>Nothing featured in {town.name} yet</b></div>}
        <div className="wh-side">
          {loading ? [0, 1].map(i => <div key={i} className="home-skel wh-hero-card" aria-hidden />) : side.map(v => <PlaceCard key={v.id} v={v} />)}
        </div>
      </section>

      <section className="wh-events">{events}</section>

      {(loading || fourMoods.length > 0) && (
        <section>
          <SectionTop eyebrow="Choose the vibe" title="What are you in the mood for?" href="/experiences" link="All experiences" />
          <div className="wh-grid4">
            {loading ? [0, 1, 2, 3].map(i => <div key={i} className="home-skel wh-mood" aria-hidden />)
              : fourMoods.map(m => (
                <Link key={m.id} href={`/experiences?mood=${m.id}`} className="wh-mood">
                  {m.coverImage && <Img src={m.coverImage} alt="" width={600} height={760} sizes="25vw" />}
                  <span className="wh-shade" />
                  <span className="wh-hero-t"><b className="xl">{m.name}</b><small>{MOOD_SUB[m.name] ?? m.description}</small></span>
                </Link>
              ))}
          </div>
        </section>
      )}

      {bon.length > 0 && (
        <section>
          <SectionTop eyebrow="Near you now" title="B.O.N members around you" href="/marketplace" link="Open Market" />
          <div className="wh-grid4">
            {bon.map(v => (
              <Link key={v.id} href={`/vendor/${v.id}`} className="wh-place">
                <span className="wh-place-img">
                  {v.image && <Img src={v.image} alt="" width={600} height={400} sizes="25vw" />}
                  {v.bon && <span className="wh-badge">★ B.O.N</span>}
                  <span className="wh-heart" onClick={e => e.preventDefault()}><SaveHeart kind="vendors" id={v.id} size={16} /></span>
                </span>
                <span className="wh-place-t"><b>{v.name}</b><small>{[labels.category(v.category), openLine(v.open)].filter(Boolean).join(' · ')}</small></span>
              </Link>
            ))}
          </div>
        </section>
      )}

      {spots && spots.length > 0 && (
        <section>
          <SectionTop eyebrow="Photo spots" title="See it before you go" href="/explore" link="All photo spots" />
          <div className="wh-grid6">
            {spots.map(s => (
              <Link key={s.id} href={`/photospot/${s.id}`} className="wh-spot">
                <Img src={s.officialPhoto} alt="" width={400} height={640} sizes="17vw" />
                <span className="wh-shade" />
                <span className="wh-tag"><Icon name="play" size={11} /> Photo spot</span>
                <span className="wh-hero-t"><b>{s.name}</b><small>{s.bestTime}</small></span>
              </Link>
            ))}
          </div>
        </section>
      )}
    </div>
  )
}
