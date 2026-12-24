// app/onboarding/page.tsx — the three first questions after sign-up, full
// screen over a video (docs/mockups/redesign/GuestWebOnboard*.dc.html):
//   1 of 3  Visiting, or home?        two picture cards (keys 1, 2)
//   2 of 3  When are you in <town>?   visiting: town chips + two-month
//                                     calendar, "This weekend", "I don't know
//                                     yet"; home: which town is home
//   3 of 3  What's the vibe?          one or more of four cards (keys 1–4)
// Back, "Skip for now" and Continue (Enter) on every step. Nothing here needs
// an account: the answers stay on the device and move onto the account at
// sign-up (lib/stage-client.ts). A stay or partner code is added later on the
// trip (or by a /p/<code> link). ?step=dates jumps straight to the dates.
'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import Icon from '@/lib/icons'
import { useErrorText } from '@/lib/i18n-client'
import { useRegion } from '@/components/RegionProvider'
import SmartVideo from '@/components/SmartVideo'
import { useMe, useWide } from '@/components/ui'
import { VIBES, saveVibes, type Vibe } from '@/lib/vibes'
import { jamaicaDayKey } from '@/lib/trip-dates'
import { markOnboarded } from '@/lib/onboarding'
import { townFor, type CityCode } from '@/lib/regions'
import { arrivalDone } from '@/lib/arrival-client'
import { addTrip, setTravelerType } from '@/lib/stage-client'
import { startTrip } from '@/lib/stage-actions'
import { inJamaica } from '@/lib/places-geo'
import { triggerHaptic } from '@/lib/haptics'
import { nightsBetween } from '@/components/RangeCalendar'

type Step = 1 | 2 | 3
type Who = 'visit' | 'home'

const BG: Record<Step, string> = { 1: 'negril-lighthouse', 2: 'ricks-cafe-sunset', 3: 'west-end-cliffs' }
const POPULAR_TOWNS: CityCode[] = ['NEGRIL', 'MONTEGO_BAY', 'OCHO_RIOS', 'KINGSTON', 'PORT_ANTONIO', 'TREASURE_BEACH', 'RUNAWAY_BAY', 'FALMOUTH']
const VIBE_CARD: Record<Vibe, { media: string; video: boolean; sub: string }> = {
  Party: { media: 'pushcart', video: false, sub: 'Out Til Sunrise · Rum & Bass' },
  Chill: { media: 'seven-mile-beach', video: true, sub: 'R&R · Hangover Cures' },
  Adventure: { media: 'ricks-cafe-sunset', video: true, sub: 'Water Life · Solo Missions' },
  Romance: { media: 'blue-hole-mineral-spring', video: true, sub: 'Golden Hour · Sunset Chaser' }
}

const ymd = (d: Date) => d.toISOString().slice(0, 10)
const addDays = (day: string, n: number) => ymd(new Date(Date.parse(`${day}T12:00:00Z`) + n * 86400000))
const dayLabel = (d: string, o: Intl.DateTimeFormatOptions) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', ...o })

function position(): Promise<{ lat: number; lng: number } | null> {
  return new Promise(resolve => {
    if (!navigator.geolocation) return resolve(null)
    navigator.geolocation.getCurrentPosition(p => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }), () => resolve(null), { timeout: 8000, maximumAge: 300000 })
  })
}

/** Friday to Sunday of this week (from today if it's already the weekend). */
function thisWeekend(today: string): [string, string] {
  const dow = new Date(`${today}T12:00:00Z`).getUTCDay()
  if (dow === 0) return [today, today]
  const fri = dow >= 5 ? today : addDays(today, 5 - dow)
  return [fri, addDays(today, 7 - dow)]
}

export default function OnboardingPage() {
  const router = useRouter()
  const errorText = useErrorText()
  const { setCity } = useRegion()
  const { me } = useMe()
  const wide = useWide()
  const today = jamaicaDayKey()
  const [step, setStep] = useState<Step>(1)
  const [who, setWho] = useState<Who>('visit')
  const [town, setTown] = useState<CityCode>('NEGRIL')
  const [moreTowns, setMoreTowns] = useState(false)
  const [dates, setDates] = useState<{ start: string | null; end: string | null }>({ start: null, end: null })
  const [noDates, setNoDates] = useState(false)
  const [vibes, setVibes] = useState<Vibe[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const townName = townFor(town).name

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('step') === 'dates') setStep(2)
  }, [])

  const canGo = step !== 2 || who === 'home' || noDates || Boolean(dates.start && dates.end)

  const finish = useCallback(async (picked: Vibe[]) => {
    triggerHaptic('medium')
    saveVibes(picked)
    setBusy(true)
    setError(null)
    try {
      setCity(town)
      if (who === 'home') {
        await setTravelerType('LOCAL').catch(() => {})
        markOnboarded()
        router.push('/')
        return
      }
      if (noDates || !dates.start || !dates.end) {
        await setTravelerType('VISITOR')
        markOnboarded()
        router.push('/')
        return
      }
      const start = dates.start
      const end = dates.end < start ? start : dates.end
      const trip = await addTrip({ city: town, start, end })
      markOnboarded()
      // Dates include today and they're in Jamaica: straight into the arrival.
      if (start <= today && end >= today) {
        const pos = await position()
        if (pos && inJamaica(pos) && !arrivalDone()) { router.push(await startTrip(trip)); return }
      }
      router.push('/')
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }, [who, noDates, dates, town, today, router, setCity, errorText])

  const next = useCallback(() => {
    if (busy || !canGo) return
    triggerHaptic('light')
    setError(null)
    if (step < 3) setStep((step + 1) as Step)
    else finish(vibes)
  }, [busy, canGo, step, vibes, finish])
  const back = () => { triggerHaptic('light'); if (step > 1) setStep((step - 1) as Step); else router.back() }
  const skip = () => { markOnboarded(); router.push('/') }

  // Enter continues; number keys pick a card.
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')) return
      if (e.key === 'Enter' && !(el instanceof HTMLButtonElement)) { e.preventDefault(); next() }
      const n = Number(e.key)
      if (step === 1 && (n === 1 || n === 2)) setWho(n === 1 ? 'visit' : 'home')
      if (step === 3 && n >= 1 && n <= 4) { const v = VIBES[n - 1]; setVibes(vs => (vs.includes(v) ? vs.filter(x => x !== v) : [...vs, v])) }
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [next, step])

  const first = me?.name?.split(' ')[0]
  const title = step === 1
    ? <>{first ? <>Hi {first}.<br /></> : null}Visiting, or home?</>
    : step === 2
      ? (who === 'visit' ? <>When are you<br />in {townName}?</> : <>Which town<br />is home?</>)
      : <>What’s the vibe?</>
  const sub = step === 1
    ? `Two taps and ${townName} is set up for you. Change it any time.`
    : step === 2
      ? (who === 'visit' ? 'We’ll fill Home with what’s on while you’re here.' : 'Home shows what’s on near you, and local prices.')
      : 'Pick one or more. Experiences and Home lean that way.'
  const nights = dates.start && dates.end ? nightsBetween(dates.start, dates.end) + 1 : 0

  return (
    <main className="onb">
      <div className="onb-bg" aria-hidden>
        <SmartVideo key={BG[step]} src={`/media/${BG[step]}.mp4`} poster={`/media/${BG[step]}.jpg`} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
      </div>
      <div className="onb-shade" aria-hidden />

      <div className="onb-in">
        <header className="onb-top">
          <span className="onb-logo">ETA</span>
          <div className="onb-bars" role="progressbar" aria-valuemin={1} aria-valuemax={3} aria-valuenow={step} aria-label={`${step} of 3`}>
            {[1, 2, 3].map(i => <span key={i} className={i <= step ? 'on' : ''} />)}
          </div>
          <span className="onb-count">{step} of 3</span>
          <button type="button" className="onb-skip" onClick={skip}>Skip for now</button>
        </header>

        <h1 className="onb-h">{title}</h1>
        <p className="onb-sub">{sub}</p>

        {step === 1 && (
          <div className="onb-cards two">
            {([
              ['visit', 'I’m visiting', 'Trip mode: countdown, your day, recap', 'seven-mile-beach', true],
              ['home', 'I live in Jamaica', 'Local perks, Yaadie prices, points for bringing visitors', 'border-bottle', false]
            ] as const).map(([k, h, s, media, video], i) => (
              <button key={k} type="button" className={`onb-card${who === k ? ' on' : ''}`} aria-pressed={who === k} onClick={() => { triggerHaptic('selection'); setWho(k) }}>
                {video ? <SmartVideo src={`/media/${media}.mp4`} poster={`/media/${media}.jpg`} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }} /> : <img src={`/media/${media}.jpg`} alt="" />}
                {wide && <span className="onb-key">{i + 1}</span>}
                <span className="onb-tick">{who === k && <Icon name="check" size={16} />}</span>
                <span className="onb-card-t"><b>{h}</b><small>{s}</small></span>
              </button>
            ))}
          </div>
        )}

        {step === 2 && who === 'visit' && (
          <div className="onb-dates">
            <div className="onb-cal">
              <div className="onb-towns">
                {(moreTowns ? POPULAR_TOWNS : [town]).map(c => (
                  <button key={c} type="button" className={`onb-town${c === town ? ' on' : ''}`} onClick={() => { setTown(c); setMoreTowns(false) }}>
                    {c === town && <Icon name="mapPin" size={14} />}{townFor(c).name}
                  </button>
                ))}
                {!moreTowns && <button type="button" className="onb-town" onClick={() => setMoreTowns(true)}>+ another town</button>}
              </div>
              <Months count={wide ? 2 : 1} today={today} start={dates.start} end={dates.end} onChange={(s, e) => { setNoDates(false); setDates({ start: s, end: e }) }} />
            </div>
            <div className="onb-side">
              <div className="onb-trip">
                <span className="onb-eyebrow">Your trip</span>
                {dates.start && dates.end
                  ? <><b>{dates.start.slice(0, 7) === dates.end.slice(0, 7) ? `${dayLabel(dates.start, { day: 'numeric' })} – ${dayLabel(dates.end, { day: 'numeric', month: 'short' })}` : `${dayLabel(dates.start, { day: 'numeric', month: 'short' })} – ${dayLabel(dates.end, { day: 'numeric', month: 'short' })}`}</b><small>{nights} {nights === 1 ? 'day' : 'days'} in {townName}</small></>
                  : noDates ? <><b>Dates later</b><small>Home shows what’s on in {townName} now.</small></>
                    : dates.start ? <><b>{dayLabel(dates.start, { day: 'numeric', month: 'short' })} – ?</b><small>Now tap the day you leave.</small></>
                      : <><b>Pick your days</b><small>Tap the day you arrive, then the day you leave.</small></>}
              </div>
              <button type="button" className="onb-ghost" onClick={() => { const [s, e] = thisWeekend(today); setNoDates(false); setDates({ start: s, end: e }) }}>This weekend</button>
              <button type="button" className={`onb-ghost${noDates ? ' on' : ''}`} onClick={() => { setDates({ start: null, end: null }); setNoDates(true) }}>I don’t know yet</button>
            </div>
          </div>
        )}

        {step === 2 && who === 'home' && (
          <div className="onb-towns big">
            {POPULAR_TOWNS.map(c => (
              <button key={c} type="button" className={`onb-town${c === town ? ' on' : ''}`} aria-pressed={c === town} onClick={() => { triggerHaptic('selection'); setTown(c) }}>
                {c === town && <Icon name="mapPin" size={14} />}{townFor(c).name}
              </button>
            ))}
          </div>
        )}

        {step === 3 && (
          <div className="onb-cards four">
            {VIBES.map((v, i) => {
              const on = vibes.includes(v)
              const c = VIBE_CARD[v]
              return (
                <button key={v} type="button" className={`onb-card${on ? ' on' : ''}`} aria-pressed={on} onClick={() => { triggerHaptic('selection'); setVibes(vs => (on ? vs.filter(x => x !== v) : [...vs, v])) }}>
                  {c.video ? <SmartVideo src={`/media/${c.media}.mp4`} poster={`/media/${c.media}.jpg`} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }} /> : <img src={`/media/${c.media}.jpg`} alt="" />}
                  {wide && <span className="onb-key">{i + 1}</span>}
                  <span className="onb-tick">{on && <Icon name="check" size={16} />}</span>
                  <span className="onb-card-t"><b>{v}</b><small>{c.sub}</small></span>
                </button>
              )
            })}
          </div>
        )}

        {error && <p role="alert" className="onb-err">{error}</p>}

        <footer className="onb-foot">
          <button type="button" className="onb-back" onClick={back}>Back</button>
          {wide && <span className="onb-hint">Press <span className="ui-kbd">↵</span> to continue</span>}
          <button type="button" className="onb-go" onClick={next} disabled={busy || !canGo}>
            {step === 3 ? (who === 'visit' || vibes.length ? `Show me ${townName}` : 'Done') : 'Continue'} <Icon name="chevronRight" size={18} />
          </button>
        </footer>
      </div>
    </main>
  )
}

/** One or two month grids side by side, with earlier/later arrows. */
function Months({ count, today, start, end, onChange }: { count: number; today: string; start: string | null; end: string | null; onChange: (s: string | null, e: string | null) => void }) {
  const [offset, setOffset] = useState(0)
  const base = useMemo(() => { const [y, m] = today.split('-').map(Number); return { y, m: m - 1 } }, [today])
  const tap = (day: string) => {
    triggerHaptic('selection')
    if (!start || end) onChange(day, null)
    else if (day < start) onChange(day, null)
    else onChange(start, day)
  }
  return (
    <div className="onb-months">
      {Array.from({ length: count }, (_, k) => {
        const d = new Date(Date.UTC(base.y, base.m + offset + k, 1))
        const y = d.getUTCFullYear(), m = d.getUTCMonth()
        const days = new Date(Date.UTC(y, m + 1, 0)).getUTCDate()
        const lead = (new Date(Date.UTC(y, m, 1)).getUTCDay() + 6) % 7
        return (
          <section key={k} className="onb-month" aria-label={d.toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })}>
            <div className="onb-month-h">
              {k === 0 && <button type="button" aria-label="Earlier" disabled={offset === 0} onClick={() => setOffset(o => o - 1)}><Icon name="chevronLeft" size={16} /></button>}
              <b>{d.toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })}</b>
              {k === count - 1 && <button type="button" aria-label="Later" disabled={offset > 11} onClick={() => setOffset(o => o + 1)}><Icon name="chevronRight" size={16} /></button>}
            </div>
            <div className="onb-grid">
              {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((w, i) => <span key={`w${i}`} className="onb-wd">{w}</span>)}
              {Array.from({ length: lead }, (_, i) => <span key={`b${i}`} />)}
              {Array.from({ length: days }, (_, i) => {
                const day = `${y}-${String(m + 1).padStart(2, '0')}-${String(i + 1).padStart(2, '0')}`
                const cls = ['onb-day', day === start && 'start', day === end && 'end', start && end && day > start && day < end && 'in'].filter(Boolean).join(' ')
                return <button key={day} type="button" className={cls} disabled={day < today} onClick={() => tap(day)} aria-pressed={Boolean(cls.includes(' '))}>{i + 1}</button>
              })}
            </div>
          </section>
        )
      })}
    </div>
  )
}
