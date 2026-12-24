'use client'

// Today (Spec 7, redesign "Today"): everything that happens at the counter,
// in the order it's needed. Get paid (gold) is the biggest thing; Make a bill
// beside it. A payment chimes the moment it lands (the screen asks every 2
// seconds). Then the request waiting for an answer (Accept, Other time,
// Decline), who's coming in today with their payment status in words,
// tonight's events and live payments. With PAYMENTS_LIVE off, Get paid and
// Make a bill say "Payments start soon"; bookings still work.
import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { errorText } from '@/lib/errors'
import Icon from '@/lib/icons'
import { offlineCheck, type TodayRow } from '@/lib/booking-offline'
import {
  Avatar, BarChart, Button, Card, CardHeader, EmptyState, Field, List, ListRow, Sheet, Skeleton, SkeletonList, StatTile, StatusTag, useMe,
} from '@/components/ui'
import { chime, statusOf, OtherTime, type Check, type Payment, type Row, type Today } from '../today-lib'
import { apiJson, jmClock, jmDayLabel, leftUntil, useBiz, useMoney, StateBanner } from '../biz-ui'

const timeOf = (r: Row) => { if (!r.time) return jmClock(r.date); const [h, m] = r.time.split(':').map(Number); return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}` }

export default function TodayScreen({ params }: { params: { id: string } }) {
  const { biz, can, reload, setWaiting } = useBiz()
  const money = useMoney()
  const { me } = useMe()
  const [today, setToday] = useState<Today | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [flash, setFlash] = useState<Payment | null>(null)
  const [check, setCheck] = useState<Check | null>(null)
  const [codeInput, setCodeInput] = useState('')
  const [other, setOther] = useState<Row | null>(null)
  const [payout, setPayout] = useState<{ cents: number; day: string } | null>(null)
  const since = useRef<string | null>(null)
  const seen = useRef<Set<string>>(new Set())

  const load = useCallback(async () => {
    const t = await apiJson<Today>(`/api/biz/${params.id}/today`)
    setToday(t); setWaiting(t.requests.length)
    // Kept on the phone for the door check with no signal (Spec 3).
    try { localStorage.setItem(`eta_biz_today_${params.id}`, JSON.stringify(t)) } catch { /* full */ }
    since.current = t.at
    t.payments.forEach(p => seen.current.add(p.id))
  }, [params.id, setWaiting])

  useEffect(() => {
    if (!biz) return
    if (!can('take_payments')) return
    load().catch(e => {
      setError(errorText(e, 'en'))
      try { const cached = JSON.parse(localStorage.getItem(`eta_biz_today_${params.id}`) || 'null'); if (cached) setToday(cached) } catch { /* none */ }
    })
    if (can('see_money')) apiJson<{ nextPayout: { cents: number; day: string } }>(`/api/biz/${params.id}/money`).then(m => setPayout(m.nextPayout)).catch(() => {})
  }, [biz, can, load, params.id])

  // New payments: ask every 2 seconds.
  useEffect(() => {
    if (!today) return
    const timer = setInterval(async () => {
      if (!since.current || !navigator.onLine) return
      try {
        const r = await apiJson<{ payments: Payment[]; at: string }>(`/api/biz/${params.id}/today?since=${encodeURIComponent(since.current)}`)
        const fresh = r.payments.filter(p => !seen.current.has(p.id))
        since.current = r.at
        if (!fresh.length) return
        fresh.forEach(p => seen.current.add(p.id))
        setToday(t => (t ? { ...t, payments: [...fresh, ...t.payments] } : t))
        const paid = fresh.find(p => p.type === 'PAYMENT')
        if (paid) {
          setFlash(paid); chime('paid'); navigator.vibrate?.(200)
          setTimeout(() => setFlash(f => (f?.id === paid.id ? null : f)), 6000)
        }
      } catch { /* next tick */ }
    }, 2000)
    return () => clearInterval(timer)
  }, [today, params.id])

  const answer = async (row: Row, action: 'confirm' | 'decline' | 'suggest' | 'arrived' | 'no_show', suggestedTime?: string) => {
    try { await apiJson(`/api/vendor-app/vendors/${params.id}/bookings/${row.id}`, { body: { action, ...(suggestedTime ? { suggestedTime } : {}) } }); await load() } catch (e) { setError(errorText(e, 'en')) }
  }
  // Proof of payment: type the code or tap the name. Live from ETA; from the phone's copy with no signal.
  const checkBooking = async (input: { code?: string; bookingId?: string }) => {
    try {
      setCheck(await apiJson<Check>(`/api/biz/${params.id}/bookings/check`, { body: input }))
      await load().catch(() => {})
    } catch {
      const cached = (() => { try { return JSON.parse(localStorage.getItem(`eta_biz_today_${params.id}`) || 'null') as Today | null } catch { return null } })()
      setCheck(offlineCheck((cached?.bookings ?? []) as unknown as TodayRow[], input) as Check)
    }
  }
  const toggleClosed = async () => {
    if (!today) return
    try { const r = await apiJson<{ closedToday: boolean }>(`/api/biz/${params.id}/closed-today`, { body: { closed: !today.closedToday } }); setToday({ ...today, closedToday: r.closedToday }); void reload() } catch (e) { setError(errorText(e, 'en')) }
  }

  // A role without payments (door staff) only sees what it can do.
  if (biz && !can('take_payments')) {
    return (
      <div className="ui-stack">
        <PageTitle name={biz.name} />
        <StateBanner biz={biz} />
        <Card lift><EmptyState icon="ticket" title="Door mode is in Events" text="Your role can scan tickets at the door. Open the event to start." action={<Button size="md" href={`/biz/${params.id}/events`}>Open events</Button>} /></Card>
      </div>
    )
  }
  if (!biz || !today) {
    return (
      <div className="ui-stack" aria-busy="true">
        {error ? <p role="alert" className="ui-field-error">{error}</p> : null}
        <Skeleton h={40} w="60%" /><Skeleton h={180} r={22} /><SkeletonList rows={3} />
      </div>
    )
  }

  const takenCents = today.payments.reduce((n, p) => n + (p.type === 'PAYMENT' ? p.amountCents : -p.amountCents), 0)
  const paidCount = today.payments.filter(p => p.type === 'PAYMENT').length
  const rows = [...today.bookings, ...today.reservations]
  const request = today.requests[0]
  const live = today.paymentsLive && biz.state === 'LIVE'
  const guests = rows.reduce((n, r) => n + (r.status !== 'NO_SHOW' ? r.partySize : 0), 0)
  const hour = Number(new Date().toLocaleString('en-US', { hour: 'numeric', hour12: false, timeZone: 'America/Jamaica' }))
  const greet = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'
  const byHour = Array.from({ length: 14 }, (_, i) => 10 + i).map(h => {
    const cents = today.payments.filter(p => p.type === 'PAYMENT' && Number(new Date(p.at).toLocaleString('en-US', { hour: 'numeric', hour12: false, timeZone: 'America/Jamaica' })) === h).reduce((n, p) => n + p.amountCents, 0)
    return { label: String(h > 12 ? h - 12 : h), value: cents, text: money(cents), now: h === hour, ghost: h > hour }
  })

  return (
    <div className="ui-stack" style={{ gap: 16 }}>
      {/* Phone header */}
      <div className="ui-between ui-phone-only">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
          <Link href="/" className="biz-pill" aria-label="Switch to your guest account"><Icon name="shuffle" size={14} />Business · {jmDayLabel(new Date(), { weekday: 'short', day: 'numeric', month: 'short' })}</Link>
          <span className="ui-trunc" style={{ fontWeight: 700, fontSize: 24 }}>{biz.name}</span>
        </div>
        {can('edit_listing') && (
          <button type="button" className="ui-chip" style={{ height: 44, fontWeight: 700 }} aria-pressed={!today.closedToday} onClick={toggleClosed}>
            <span style={{ width: 10, height: 10, borderRadius: 5, background: today.closedToday ? 'var(--bad)' : 'var(--ok)' }} />{today.closedToday ? 'Closed today' : 'Open'}
          </button>
        )}
      </div>

      {/* Web header */}
      <div className="ui-between ui-wide-only" style={{ alignItems: 'flex-end' }}>
        <div>
          <span className="ui-eyebrow">{jmDayLabel(new Date(), { weekday: 'long', day: 'numeric', month: 'long' })} · {jmClock(new Date().toISOString())}</span>
          <h1 className="ui-display" style={{ marginTop: 4 }}>{greet}{me ? `, ${me.name.split(' ')[0]}` : ''}</h1>
        </div>
        <div className="ui-hstack">
          {can('edit_listing') && <Button variant="outline" size="md" onClick={toggleClosed} icon={<span style={{ width: 10, height: 10, borderRadius: 5, background: today.closedToday ? 'var(--bad)' : 'var(--ok)' }} />}>{today.closedToday ? 'Closed today' : 'Open today'}</Button>}
          {live && <Button size="md" icon="plus" href={`/biz/${params.id}/bill`}>Make a bill</Button>}
        </div>
      </div>

      <StateBanner biz={biz} />
      {error && <p role="alert" className="ui-field-error">{error}</p>}
      {flash && (
        <div role="status" aria-live="assertive" className="ui-banner ok" style={{ fontSize: 17 }}>
          <Icon name="check" size={20} /><span className="ui-grow"><b>{money(flash.amountCents)} paid</b> · {flash.guest} · {jmClock(flash.at)}</span>
        </div>
      )}

      {/* Get paid — phone */}
      <div className="ui-phone-only" style={{ borderRadius: 22, background: 'var(--rum)', padding: 18, display: 'flex', flexDirection: 'column', gap: 14 }}>
        {live ? (
          <Link href={`/biz/${params.id}/qr`} style={{ height: 78, borderRadius: 16, background: 'var(--gold)', color: '#000', textDecoration: 'none', display: 'flex', alignItems: 'center', gap: 14, padding: '0 18px' }}>
            <Icon name="qr" size={34} />
            <span style={{ display: 'flex', flexDirection: 'column' }}><span style={{ fontWeight: 700, fontSize: 22 }}>Get paid</span><span style={{ fontSize: 14, fontWeight: 600 }}>Show your QR. Guest types the amount.</span></span>
          </Link>
        ) : (
          <div style={{ minHeight: 78, borderRadius: 16, background: 'rgba(255,255,255,.14)', color: '#fff', display: 'flex', alignItems: 'center', gap: 14, padding: '12px 18px' }}>
            <Icon name="qr" size={30} />
            <span style={{ display: 'flex', flexDirection: 'column' }}><span style={{ fontWeight: 700, fontSize: 19 }}>Payments start soon</span><span style={{ fontSize: 14 }}>{biz.state === 'LIVE' ? 'Bookings and free tickets work now.' : 'Guests can pay once you’re live.'}</span></span>
          </div>
        )}
        <div className="ui-between">
          <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <span style={{ fontSize: 13, fontWeight: 700, color: '#FFD1CA', textTransform: 'uppercase', letterSpacing: '.06em' }}>Today</span>
            <span className="ui-num" style={{ fontSize: 26, color: '#F2F2F7' }}>{money(takenCents)}</span>
            <span style={{ fontSize: 14, fontWeight: 600, color: '#FFE3DE' }}>{paidCount} {paidCount === 1 ? 'payment' : 'payments'}</span>
          </span>
          {live && <Link href={`/biz/${params.id}/bill`} style={{ textDecoration: 'none', display: 'flex', alignItems: 'center', height: 44, padding: '0 16px', borderRadius: 22, border: '1.5px solid #E0796D', color: '#F2F2F7', fontWeight: 600, fontSize: 15 }}>Make a bill</Link>}
        </div>
      </div>

      {/* Get paid + numbers — web */}
      <div className="ui-wide-only biz-today-grid">
        {live ? (
          <Link href={`/biz/${params.id}/qr`} className="ui-card link" style={{ gridRow: 'span 2', background: 'var(--gold)', color: '#000', borderRadius: 22, padding: 22, display: 'flex', gap: 20, alignItems: 'center', boxShadow: '0 18px 40px rgba(255,184,0,.35)' }}>
            <span style={{ background: '#fff', borderRadius: 16, padding: 14, display: 'flex' }}><Icon name="qr" size={96} /></span>
            <span style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span className="ui-eyebrow" style={{ color: '#000' }}>Get paid</span>
              <b style={{ fontSize: 28, letterSpacing: '-.02em' }}>Show my QR</b>
              <span style={{ fontSize: 15 }}>Guest scans, pays from their wallet. Lands here in 3 seconds.</span>
              <span className="ui-hstack" style={{ marginTop: 6 }}><span className="ui-btn dark sm">Full screen <span className="ui-kbd">Q</span></span></span>
            </span>
          </Link>
        ) : (
          <Card lift style={{ gridRow: 'span 2' }}><EmptyState icon="card" title="Payments start soon" text={biz.state === 'LIVE' ? 'Get paid and Make a bill open when ETA payments go live. Bookings and free tickets work now.' : 'Guests can pay once you’re live.'} /></Card>
        )}
        <StatTile lift label="Taken today" value={money(takenCents)} sub={`${paidCount} ${paidCount === 1 ? 'payment' : 'payments'}`} />
        <StatTile lift label="Guests booked today" value={guests} sub={`${rows.length} ${rows.length === 1 ? 'booking' : 'bookings'}`} />
        {can('see_money') && payout ? <StatTile lift label="Next payout" value={money(payout.cents)} sub={jmDayLabel(`${payout.day}T12:00:00-05:00`)} /> : <StatTile lift label="Requests" value={today.requests.length} sub="waiting for your answer" />}
        <StatTile lift label="Tonight" value={today.events.length ? today.events.reduce((n, e) => n + e.sold, 0) : '—'} sub={today.events.length ? `tickets · ${today.events[0].title}` : 'No events tonight'} />
      </div>

      {/* The request waiting */}
      {request && can('bookings') && (
        <Card gold pad className="ui-stack tight" label="Needs your answer">
          <div className="ui-between"><span className="ui-eyebrow">Needs your answer</span>{leftUntil(request.respondBy) && <span style={{ fontSize: 14, fontWeight: 700, color: 'var(--rum-text)' }}>{leftUntil(request.respondBy)}</span>}</div>
          <div><div style={{ fontWeight: 600, fontSize: 19 }}>{request.name} · {request.partySize === 1 ? '1 person' : `table for ${request.partySize}`}</div>
            <div className="ui-sub">{jmDayLabel(request.date, { weekday: 'long' }) === jmDayLabel(new Date(), { weekday: 'long' }) ? 'Tonight' : jmDayLabel(request.date)}, {timeOf(request)}{request.note ? ` · “${request.note}”` : ''}</div></div>
          <div className="ui-hstack">
            <Button className="ui-grow" style={{ height: 50 }} kbd="A" onClick={() => answer(request, 'confirm')}>Accept</Button>
            <Button className="ui-grow" style={{ height: 50 }} variant="outline" onClick={() => setOther(request)}>Other time</Button>
            <button type="button" className="ui-btn outline" style={{ width: 50, height: 50, padding: 0 }} aria-label="Decline" onClick={() => { if (window.confirm(`Decline ${request.name}’s request?`)) void answer(request, 'decline') }}><Icon name="close" size={18} /></button>
          </div>
          {today.requests.length > 1 && <Link href={`/biz/${params.id}/calendar`} className="ui-link" style={{ fontSize: 14 }}>{today.requests.length - 1} more waiting in Calendar</Link>}
        </Card>
      )}

      <div className="biz-today-cols">
        <div className="ui-stack" style={{ gap: 10 }}>
          <div className="ui-between" style={{ alignItems: 'baseline' }}><h2 className="ui-t2" style={{ fontWeight: 600 }}>Coming in today</h2><span style={{ fontSize: 14, fontWeight: 700, color: 'var(--ink2)' }}>{rows.length} {rows.length === 1 ? 'booking' : 'bookings'}</span></div>
          {can('bookings') && (
            <form onSubmit={e => { e.preventDefault(); if (codeInput.trim()) void checkBooking({ code: codeInput.trim() }) }} className="ui-hstack">
              <Field className="ui-grow" aria-label="Booking code" value={codeInput} onChange={e => setCodeInput(e.target.value.toUpperCase())} placeholder="Check a booking code" autoCapitalize="characters" style={{ height: 46 }} />
              <Button type="submit" variant="outline" size="md">Check</Button>
            </form>
          )}
          {check && (
            <button type="button" onClick={() => setCheck(null)} role="status" className={`ui-banner ${!check.valid ? 'bad' : check.dueCents > 0 ? 'gold' : 'ok'}`} style={{ border: 0, fontSize: 19, fontWeight: 800, textAlign: 'left', cursor: 'pointer' }}>
              <span className="ui-grow">
                {!check.valid ? check.message : check.dueCents > 0 ? `Collect ${money(check.dueCents)} · ${check.name}` : check.status === 'FREE' ? `Booked · ${check.name}` : `Paid · ${money(check.paidCents)} · ${check.name}`}
                {check.offline && <span style={{ display: 'block', fontSize: 13, fontWeight: 500 }}>No signal: from the list on this phone</span>}
              </span>
            </button>
          )}
          {rows.length === 0 ? (
            <Card line><EmptyState compact icon="calendar" title="No bookings today yet" text={biz.acceptsReservations ? 'New bookings show here the moment they’re made.' : 'Turn on bookings so guests can ask for a table.'} action={!biz.acceptsReservations && can('edit_listing') ? <Button size="md" href={`/biz/${params.id}/availability`}>Turn on bookings</Button> : undefined} /></Card>
          ) : (
            <List line>
              {rows.map(r => {
                const st = statusOf(r, money)
                return (
                  <ListRow key={r.id} time={timeOf(r)} title={r.name} sub={`${r.partySize === 1 ? '1 person' : `${r.partySize} people`}${r.note ? ` · ${r.note}` : ''}`}
                    onClick={can('bookings') ? () => checkBooking({ bookingId: r.id }) : undefined}
                    trail={<>
                      <StatusTag tone={st.tone}>{st.text}</StatusTag>
                      {r.status === 'CONFIRMED' && can('bookings') && <span className="ui-wide-only"><Button size="sm" variant="quiet" onClick={() => answer(r, 'arrived')}>Here</Button></span>}
                    </>} />
                )
              })}
            </List>
          )}
          {today.events.map(e => (
            <Card key={e.id} line pad className="ui-between">
              <span><b>{e.title}</b> · {jmClock(e.startAt)}<br /><span className="ui-small">{e.sold} sold · {e.checkedIn} checked in</span></span>
              {can('door') && <Button size="sm" variant="dark" href={`/biz/${params.id}/events/${e.id}/door`}>Door mode</Button>}
            </Card>
          ))}
          <p className="ui-small">Arrived and no-shows can be marked until midnight.</p>
        </div>

        <div className="ui-stack ui-wide-only" style={{ gap: 14 }}>
          <Card lift>
            <CardHeader title="Takings by hour" sub="Dashed = still to come today" />
            <div style={{ padding: '0 20px 16px' }}><BarChart label="Takings by hour" bars={byHour} height={150} /></div>
          </Card>
          <List lift>
            <CardHeader title={<span className="ui-live">Live payments</span>} action={can('see_money') ? <Link className="ui-link" href={`/biz/${params.id}/money`}>Money</Link> : undefined} />
            {today.payments.length === 0 && <div style={{ padding: '0 20px 18px' }} className="ui-small">None yet today. They land here within 3 seconds.</div>}
            {today.payments.slice(0, 6).map(p => (
              <ListRow key={p.id} lead={<Avatar name={p.guest} size={38} />} title={p.guest} sub={`${jmClock(p.at)}${p.staff ? ` · ${p.staff}` : ''}${p.tipCents ? ` · ${money(p.tipCents)} tip` : ''}`}
                trail={<b className="ui-num" style={{ color: p.type === 'REFUND' ? 'var(--bad-ink)' : 'var(--ink)' }}>{p.type === 'REFUND' ? `Refund ${money(-p.amountCents)}` : money(p.amountCents)}</b>} />
            ))}
          </List>
        </div>
      </div>

      <Sheet open={!!other} onClose={() => setOther(null)} title="Offer another time" sub={other ? `${other.name} · ${other.partySize} people` : undefined}>
        {other && <OtherTime row={other} onPick={iso => { void answer(other, 'suggest', iso); setOther(null) }} />}
      </Sheet>
    </div>
  )
}

function PageTitle({ name }: { name: string }) {
  return <h1 className="ui-t1">{name}</h1>
}


