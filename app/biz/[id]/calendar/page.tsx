'use client'

// Calendar (redesign "Calendar" and "Web · Calendar"): bookings, requests,
// events and closed days. Phone: a 7-day strip, the request waiting for an
// answer, then the day's list. Web: Day / Week / Month with a legend and
// the booking (or request) in a side panel, answered with A and D.
import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { errorText } from '@/lib/errors'
import Icon from '@/lib/icons'
import { Button, Card, EmptyState, ErrorBox, Field, IconButton, List, ListRow, Segmented, Sheet, SkeletonList, StatusTag, ToggleRow, NoAccess } from '@/components/ui'
import { apiJson, jmDayKey, leftUntil, useBiz, useMoney, PageHead } from '../../biz-ui'
import { BookingDetail, isLive, isRequest, shortName, tagOf, timeOfB, whatOf, type CalBooking, type CalEvent } from '../../calendar-lib'

interface Bookable { id: string; name: string; kind: string; placesPerTime: number; countBy: string; tableSize: number | null; times: Record<string, string[]>; closedDays: string[]; active: boolean }

type View = 'day' | 'week' | 'month'
const DOW = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']
const noon = (key: string) => new Date(`${key}T12:00:00Z`)
const addDays = (key: string, n: number) => { const d = noon(key); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
const dowOf = (key: string) => noon(key).getUTCDay()
const mondayOf = (key: string) => addDays(key, -((dowOf(key) + 6) % 7))
const label = (key: string, o: Intl.DateTimeFormatOptions) => noon(key).toLocaleDateString('en-GB', { ...o, timeZone: 'UTC' })
const hourOf = (b: CalBooking) => {
  if (b.time) { const [h, m] = b.time.split(':').map(Number); return h + m / 60 }
  const d = new Date(b.date); return ((d.getUTCHours() + 19) % 24) + d.getUTCMinutes() / 60 // Jamaica is UTC−5, no summer time
}
const hourOfIso = (iso: string) => { const d = new Date(iso); return ((d.getUTCHours() + 19) % 24) + d.getUTCMinutes() / 60 }
const hourText = (h: number) => (h === 0 ? '12 am' : h < 12 ? `${h} am` : h === 12 ? '12 pm' : `${h - 12} pm`)

export default function CalendarScreen({ params }: { params: { id: string } }) {
  const { biz, can, setWaiting } = useBiz()
  const money = useMoney()
  const search = useSearchParams()
  const today = jmDayKey()
  const [view, setView] = useState<View>('week')
  const [day, setDay] = useState(search.get('day') || today)
  const [bookings, setBookings] = useState<CalBooking[] | null>(null)
  const [events, setEvents] = useState<CalEvent[]>([])
  const [bookables, setBookables] = useState<Bookable[]>([])
  const [error, setError] = useState<string | null>(null)
  const [picked, setPicked] = useState<string | null>(null)
  const [block, setBlock] = useState(false)
  const q = (search.get('q') || '').trim().toLowerCase()

  // The days on screen: the phone strip (7 days from today) and the web view.
  const range = useMemo(() => {
    let from = view === 'day' ? day : view === 'week' ? mondayOf(day) : mondayOf(`${day.slice(0, 8)}01`)
    let to = view === 'day' ? day : view === 'week' ? addDays(from, 6) : addDays(from, 41)
    const stripEnd = addDays(today, 6)
    if (today < from) from = today
    if (stripEnd > to) to = stripEnd
    if (day < from) from = day
    if (day > to) to = day
    return { from, to }
  }, [view, day, today])

  const load = useCallback(async () => {
    setError(null)
    const fromIso = new Date(`${range.from}T00:00:00-05:00`).toISOString()
    const toIso = new Date(`${range.to}T23:59:59-05:00`).toISOString()
    const [b, e, k] = await Promise.all([
      apiJson<{ bookings: CalBooking[] }>(`/api/vendor-app/vendors/${params.id}/bookings?from=${encodeURIComponent(fromIso)}&to=${encodeURIComponent(toIso)}`),
      apiJson<{ events: CalEvent[] }>(`/api/biz/${params.id}/events`).catch(() => ({ events: [] as CalEvent[] })),
      apiJson<{ bookables: Bookable[] }>(`/api/biz/${params.id}/bookables`).catch(() => ({ bookables: [] as Bookable[] })),
    ])
    setBookings(b.bookings); setEvents(e.events); setBookables(k.bookables.filter(x => x.active))
  }, [params.id, range.from, range.to])

  useEffect(() => { if (biz && can('bookings')) load().catch(e => setError(errorText(e, 'en'))) }, [biz, can, load])

  const shown = useMemo(() => (bookings ?? []).filter(b => isLive(b) || b.status === 'NO_SHOW').filter(b => !q || b.user.name.toLowerCase().includes(q) || (b.code ?? '').toLowerCase() === q), [bookings, q])
  const requests = useMemo(() => shown.filter(isRequest).sort((a, b) => Date.parse(a.respondBy ?? a.date) - Date.parse(b.respondBy ?? b.date)), [shown])
  useEffect(() => { if (bookings) setWaiting(requests.length) }, [bookings, requests.length, setWaiting])
  const byDay = useMemo(() => {
    const m = new Map<string, CalBooking[]>()
    for (const b of shown) { const k = jmDayKey(b.date); m.set(k, [...(m.get(k) ?? []), b]) }
    m.forEach(list => list.sort((a, b) => hourOf(a) - hourOf(b)))
    return m
  }, [shown])
  const eventsOn = (key: string) => events.filter(e => e.status !== 'CANCELLED' && jmDayKey(e.startAt) === key)
  const closedOn = (key: string) => (key === today && biz?.closedToday) || (bookables.length > 0 && bookables.every(k => k.closedDays.includes(key)))
  const seatsOn = (key: string) => bookables.filter(k => (k.times?.[DOW[dowOf(key)]] ?? []).length > 0).reduce((n, k) => n + k.placesPerTime * (k.countBy === 'TABLES' ? k.tableSize ?? 1 : 1), 0)

  const selected = (picked && shown.find(b => b.id === picked)) || requests[0] || null

  if (!biz) return null
  if (!can('bookings')) return <NoAccess />

  const weekStart = mondayOf(day)
  const week = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i))
  const strip = Array.from({ length: 7 }, (_, i) => addDays(today, i))
  const dayList = byDay.get(day) ?? []
  const people = dayList.filter(b => !isRequest(b)).reduce((n, b) => n + b.partySize, 0)
  const seats = seatsOn(day)
  const inView = view === 'day' ? [day] : view === 'week' ? week : []
  const weekCount = inView.reduce((n, k) => n + (byDay.get(k) ?? []).filter(b => !isRequest(b)).length, 0)
  const shift = (n: number) => setDay(view === 'day' ? addDays(day, n) : view === 'week' ? addDays(day, 7 * n) : (() => { const d = noon(`${day.slice(0, 8)}01`); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 10) })())
  const kicker = view === 'day' ? label(day, { weekday: 'long', day: 'numeric', month: 'long' }) : view === 'week' ? `${label(week[0], { day: 'numeric', month: week[0].slice(5, 7) === week[6].slice(5, 7) ? undefined : 'long' })} – ${label(week[6], { day: 'numeric', month: 'long' })}` : label(day, { month: 'long', year: 'numeric' })

  const row = (b: CalBooking, web = false) => {
    const tag = tagOf(b, money)
    return <ListRow key={b.id} time={timeOfB(b)} title={shortName(b.user.name)} sub={whatOf(b)} trail={<StatusTag tone={tag.tone}>{tag.text}</StatusTag>}
      {...(web ? { onClick: () => setPicked(b.id), selected: selected?.id === b.id } : { href: `/biz/${params.id}/calendar/${b.id}` })} />
  }
  const eventRow = (e: CalEvent) => {
    const sold = (e.types ?? []).reduce((n, t) => n + t.taken, 0), total = (e.types ?? []).reduce((n, t) => n + t.quantity, 0)
    return <ListRow key={e.id} time={timeOfB({ date: e.startAt, time: null } as CalBooking)} title={e.title} sub={`Event${total ? ` · ${sold} of ${total} tickets` : ''}`} trail={<StatusTag tone="req">Event</StatusTag>} href={`/biz/${params.id}/events/${e.id}`} />
  }

  return (
    <div className="ui-stack" style={{ gap: 18 }}>
      {/* Phone */}
      <div className="ui-phone-only ui-stack" style={{ gap: 16 }}>
        <div className="ui-between">
          <h1 className="ui-t1">Calendar</h1>
          <div className="ui-hstack">
            {can('edit_listing') && <IconButton icon="lock" label="Block out time" onClick={() => setBlock(true)} />}
            <IconButton icon="settings" label="Availability settings" href={`/biz/${params.id}/availability`} />
          </div>
        </div>
        <div className="biz-strip" role="group" aria-label="Pick a day">
          {strip.map(k => (
            <button key={k} type="button" aria-pressed={k === day} onClick={() => setDay(k)}>
              <span>{label(k, { weekday: 'short' }).slice(0, 3)}</span>
              <span className="ui-num">{Number(k.slice(8))}</span>
              <span className="biz-strip-dot" data-on={(byDay.get(k)?.length ?? 0) + eventsOn(k).length > 0 || undefined} />
            </button>
          ))}
        </div>
        {error && !bookings && <ErrorBox text={error} onRetry={() => load().catch(e => setError(errorText(e, 'en')))} />}
        {!bookings && !error && <SkeletonList rows={4} />}
        {requests[0] && (
          <Card pad href={`/biz/${params.id}/calendar/${requests[0].id}`}>
            <div className="ui-hstack">
              <StatusTag tone="req">Request</StatusTag>
              <span className="ui-grow" style={{ minWidth: 0 }}>
                <span className="ui-t3 ui-trunc" style={{ display: 'block' }}>{shortName(requests[0].user.name)} · {requests[0].kind === 'TABLE' ? `table for ${requests[0].partySize}` : `${requests[0].partySize} people`} · {timeOfB(requests[0])}</span>
                <span className="ui-small">{leftUntil(requests[0].respondBy) ? `Answer within ${leftUntil(requests[0].respondBy)!.replace(' left', '')}` : 'Waiting for your answer'}{requests.length > 1 ? ` · ${requests.length - 1} more` : ''}</span>
              </span>
              <Icon name="chevronRight" size={16} />
            </div>
          </Card>
        )}
        {bookings && (
          <>
            <div className="ui-between" style={{ alignItems: 'baseline' }}>
              <h2 className="ui-t2">{label(day, { weekday: 'long', day: 'numeric' })}</h2>
              <span className="ui-small">{closedOn(day) ? 'Closed' : seats ? `${people} of ${seats} seats booked` : `${people} ${people === 1 ? 'person' : 'people'} booked`}</span>
            </div>
            {dayList.length + eventsOn(day).length === 0
              ? <EmptyState compact icon="calendar" title={closedOn(day) ? 'Closed this day' : 'Nothing booked'} text={closedOn(day) ? 'Guests can’t book this day.' : 'New bookings show here the moment they’re made.'} />
              : <List>{[...dayList.map(b => ({ h: hourOf(b), el: row(b) })), ...eventsOn(day).map(e => ({ h: hourOfIso(e.startAt), el: eventRow(e) }))].sort((a, b) => a.h - b.h).map(x => x.el)}</List>}
            <p className="ui-small">Arrived and no-shows can be marked until midnight.</p>
          </>
        )}
      </div>

      {/* Web */}
      <div className="ui-wide-only ui-stack" style={{ gap: 18 }}>
        <PageHead eyebrow={kicker} title="Calendar" actions={<>
          <Segmented label="View" value={view} onChange={v => setView(v)} options={[{ value: 'day', label: 'Day' }, { value: 'week', label: 'Week' }, { value: 'month', label: 'Month' }]} />
          <IconButton icon="chevronLeft" label="Earlier" onClick={() => shift(-1)} />
          <Button variant="quiet" size="md" onClick={() => setDay(today)}>Today</Button>
          <IconButton icon="chevronRight" label="Later" onClick={() => shift(1)} />
          {can('edit_listing') && <Button variant="outline" size="md" icon="lock" onClick={() => setBlock(true)}>Block time</Button>}
          <Button size="md" variant="quiet" icon="settings" href={`/biz/${params.id}/availability`}>Bookings settings</Button>
        </>} />
        <div className="biz-legend">
          <span><i data-k="booked" />Booked</span><span><i data-k="req" />Request</span><span><i data-k="event" />Event</span><span><i data-k="closed" />Closed</span>
          <span className="ui-small">{requests.length} {requests.length === 1 ? 'request' : 'requests'} waiting{view !== 'month' ? ` · ${weekCount} ${weekCount === 1 ? 'booking' : 'bookings'} this ${view}` : ''}{q ? ` · matching “${search.get('q')}”` : ''}</span>
        </div>
        {error && !bookings && <ErrorBox text={error} onRetry={() => load().catch(e => setError(errorText(e, 'en')))} />}
        <div className="biz-cols c-side">
          {view === 'month'
            ? <MonthGrid day={day} today={today} byDay={byDay} events={eventsOn} closed={closedOn} onPick={k => { setDay(k); setView('day') }} />
            : <WeekGrid days={inView} today={today} byDay={byDay} events={eventsOn} closed={closedOn} selected={selected?.id ?? null} onPick={setPicked} vendorId={params.id} loading={!bookings} />}
          <aside className="ui-card pad lift" style={{ alignSelf: 'start', position: 'sticky', top: 16 }}>
            {selected
              ? <BookingDetail key={selected.id} keys vendorId={params.id} b={selected} onDone={() => { setPicked(null); void load() }} onClose={picked ? () => setPicked(null) : undefined} />
              : <EmptyState compact icon="check" title="No requests waiting" text="Pick a booking to see who’s coming, their note and how they’re paying." />}
          </aside>
        </div>
      </div>

      <BlockTime open={block} onClose={() => setBlock(false)} vendorId={params.id} day={day} bookables={bookables} onDone={() => { setBlock(false); void load() }} />
    </div>
  )
}

function WeekGrid({ days, today, byDay, events, closed, selected, onPick, vendorId, loading }: {
  days: string[]; today: string; byDay: Map<string, CalBooking[]>; events: (k: string) => CalEvent[]; closed: (k: string) => boolean
  selected: string | null; onPick: (id: string) => void; vendorId: string; loading: boolean
}) {
  const all = days.flatMap(k => [...(byDay.get(k) ?? []).map(hourOf), ...events(k).map(e => hourOfIso(e.startAt))])
  const start = Math.max(0, Math.min(12, ...all.map(Math.floor)))
  const end = Math.min(24, Math.max(23, ...all.map(h => Math.ceil(h + 1))))
  const hours = Array.from({ length: end - start }, (_, i) => start + i)
  const H = 52
  return (
    <div className="ui-card lift biz-week" style={{ ['--cols' as string]: days.length, ['--h' as string]: `${H}px` }} aria-busy={loading || undefined}>
      <div className="biz-week-head"><span />{days.map(k => <div key={k} data-today={k === today || undefined}>{label(k, { weekday: 'short', day: 'numeric' })}</div>)}</div>
      <div className="biz-week-body">
        <div className="biz-week-hours">{hours.map(h => <span key={h} className="ui-small" style={{ height: H }}>{hourText(h)}</span>)}</div>
        {days.map(k => (
          <div key={k} className="biz-week-day" style={{ height: hours.length * H }}>
            {closed(k) && <div className="biz-slot" data-k="closed" style={{ top: 0, height: hours.length * H }} title="Closed">Closed</div>}
            {events(k).map(e => {
              const top = (hourOfIso(e.startAt) - start) * H
              return <Link key={e.id} href={`/biz/${vendorId}/events/${e.id}`} className="biz-slot" data-k="event" style={{ top, height: H * 2 - 4 }} title={e.title}>{e.title}</Link>
            })}
            {(byDay.get(k) ?? []).map((b, i, list) => {
              const top = (hourOf(b) - start) * H
              const clash = list.filter(o => Math.abs(hourOf(o) - hourOf(b)) < 1)
              const lane = clash.indexOf(b), lanes = clash.length
              const text = `${isRequest(b) ? 'Request · ' : ''}${shortName(b.user.name)} · ${b.partySize}`
              return (
                <button key={b.id} type="button" className="biz-slot" data-k={isRequest(b) ? 'req' : 'booked'} aria-pressed={selected === b.id}
                  style={{ top, height: H - 4, left: `calc(${(lane / lanes) * 100}% + 3px)`, width: `calc(${100 / lanes}% - 6px)` }} title={`${timeOfB(b)} · ${text}`} onClick={() => onPick(b.id)}>{text}</button>
              )
            })}
          </div>
        ))}
      </div>
    </div>
  )
}

function MonthGrid({ day, today, byDay, events, closed, onPick }: { day: string; today: string; byDay: Map<string, CalBooking[]>; events: (k: string) => CalEvent[]; closed: (k: string) => boolean; onPick: (k: string) => void }) {
  const first = `${day.slice(0, 8)}01`
  const start = mondayOf(first)
  const cells = Array.from({ length: 42 }, (_, i) => addDays(start, i))
  return (
    <div className="ui-card lift biz-month">
      {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(d => <span key={d} className="ui-small">{d}</span>)}
      {cells.map(k => {
        const list = byDay.get(k) ?? [], reqs = list.filter(isRequest).length, ev = events(k).length
        return (
          <button key={k} type="button" onClick={() => onPick(k)} data-out={k.slice(0, 7) !== first.slice(0, 7) || undefined} data-today={k === today || undefined} data-closed={closed(k) || undefined}>
            <b className="ui-num">{Number(k.slice(8))}</b>
            {list.length - reqs > 0 && <span className="biz-slot-mini" data-k="booked">{list.length - reqs} booked</span>}
            {reqs > 0 && <span className="biz-slot-mini" data-k="req">{reqs} {reqs === 1 ? 'request' : 'requests'}</span>}
            {ev > 0 && <span className="biz-slot-mini" data-k="event">{ev === 1 ? events(k)[0].title : `${ev} events`}</span>}
            {closed(k) && <span className="biz-slot-mini" data-k="closed">Closed</span>}
          </button>
        )
      })}
    </div>
  )
}

/** Close a whole day to new bookings (every bookable), or open it again. */
function BlockTime({ open, onClose, vendorId, day, bookables, onDone }: { open: boolean; onClose: () => void; vendorId: string; day: string; bookables: Bookable[]; onDone: () => void }) {
  const [date, setDate] = useState(day)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => { if (open) { setDate(day); setError(null) } }, [open, day])
  const isClosed = bookables.length > 0 && bookables.every(k => k.closedDays.includes(date))
  const save = async (close: boolean) => {
    setBusy(true); setError(null)
    try {
      for (const k of bookables) {
        const closedDays = close ? Array.from(new Set([...k.closedDays, date])).sort() : k.closedDays.filter(d => d !== date)
        try { await apiJson(`/api/biz/${vendorId}/bookables/${k.id}`, { method: 'PATCH', body: { closedDays } }) }
        catch (e) {
          // Closing a day with bookings on it: they stay; say so first.
          if ((e as { code?: string }).code !== 'OVERBOOK' || !window.confirm(`${errorText(e, 'en')}\n\nClose it anyway? Bookings already made stay.`)) throw e
          await apiJson(`/api/biz/${vendorId}/bookables/${k.id}`, { method: 'PATCH', body: { closedDays, confirm: true } })
        }
      }
      onDone()
    } catch (e) { setError(errorText(e, 'en')) } finally { setBusy(false) }
  }
  return (
    <Sheet open={open} onClose={onClose} title="Block out time" sub="Guests can’t book a closed day. Bookings already made stay.">
      {bookables.length === 0
        ? <EmptyState compact icon="calendar" title="Nothing bookable yet" text="Set your tables or times first." action={<Button href={`/biz/${vendorId}/availability`}>Bookings settings</Button>} />
        : <div className="ui-stack">
            <Field label="Day" type="date" value={date} min={jmDayKey()} onChange={e => setDate(e.target.value)} />
            <ToggleRow title={`Closed ${label(date, { weekday: 'long', day: 'numeric', month: 'long' })}`} sub={bookables.map(k => k.name).join(', ')} checked={isClosed} disabled={busy} onChange={v => void save(v)} />
            {error && <p role="alert" className="ui-field-error">{error}</p>}
            <Button block variant="quiet" onClick={onClose}>Done</Button>
          </div>}
    </Sheet>
  )
}
