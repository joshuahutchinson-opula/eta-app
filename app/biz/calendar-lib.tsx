'use client'

// Calendar data (redesign "Calendar" and "Booking request"): bookings,
// requests and events on one timeline, and the booking detail shown as a
// side panel on the web and as its own screen on a phone.
import { useEffect, useRef, useState } from 'react'
import { errorText } from '@/lib/errors'
import { Avatar, Button, List, Sheet, StatusTag, type Tone } from '@/components/ui'
import { apiJson, jmClock, jmDayLabel, leftUntil, useMoney } from './biz-ui'
import { OtherTime, type Row } from './today-lib'

export interface CalBooking {
  id: string; status: string; date: string; time: string | null; partySize: number; note: string | null; kind: string
  payment: string; priceCents: number; paidCents: number; depositCents: number; rule: string; respondBy: string | null; code: string | null; priority: boolean
  user: { id: string; name: string; avatarUrl: string | null }
  experience: { id: string; name: string } | null
}
export interface CalEvent { id: string; title: string; startAt: string; venueName: string; status: string; types?: { quantity: number; taken: number }[] }

/** Names shown to others are "First L." (Spec 6). */
export const shortName = (name: string) => { const p = name.trim().split(/\s+/); return p.length > 1 ? `${p[0]} ${p[p.length - 1][0]}.` : p[0] }

export const isRequest = (b: CalBooking) => (b.status === 'REQUESTED' || b.status === 'PENDING')
export const isLive = (b: CalBooking) => !['CANCELLED', 'DECLINED', 'LAPSED', 'UNCONFIRMED'].includes(b.status)

export function tagOf(b: CalBooking, money: (c: number) => string): { text: string; tone: Tone } {
  if (isRequest(b)) return { text: 'Request', tone: 'req' }
  if (b.status === 'COMPLETED') return { text: 'Here', tone: 'ok' }
  if (b.status === 'NO_SHOW') return { text: 'No-show', tone: 'bad' }
  if (b.status === 'CANCELLED') return { text: 'Cancelled', tone: 'bad' }
  if (b.status === 'DECLINED') return { text: 'Declined', tone: 'bad' }
  const due = Math.max(0, b.priceCents - b.paidCents)
  if (b.payment === 'FREE' && b.priceCents === 0) return { text: 'Booked', tone: 'here' }
  if (due === 0) return { text: 'Paid', tone: 'ok' }
  if (b.paidCents > 0) return { text: `${money(due)} due`, tone: 'due' }
  return { text: 'Pay here', tone: 'here' }
}

const hm = (t: string) => { const [h, m] = t.split(':').map(Number); return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}` }
export const timeOfB = (b: CalBooking) => (b.time ? hm(b.time) : jmClock(b.date))
export const whatOf = (b: CalBooking) => `${b.kind === 'TABLE' ? `Table for ${b.partySize}` : b.partySize === 1 ? '1 person' : `${b.partySize} people`}${b.experience ? ` · ${b.experience.name}` : ''}${b.note ? ` · ${b.note}` : ''}`

const RULE: Record<string, string> = { FLEXIBLE: 'Free until 24 h before', STANDARD: 'Full refund 48 h before, half after', STRICT: 'Half refund up to 7 days before' }
const PAYMENT: Record<string, string> = { FREE: 'Free', PAY_NOW: 'Paid when booking', DEPOSIT: 'Deposit', AT_PLACE: 'Pays at your place' }

/** One booking: who, when, party, note, payment, the cancellation rule, and the answer buttons. */
export function BookingDetail({ vendorId, b, onDone, onClose, keys }: { vendorId: string; b: CalBooking; onDone: () => void; onClose?: () => void; keys?: boolean }) {
  const money = useMoney()
  const [other, setOther] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const tag = tagOf(b, money)
  const act = async (action: 'confirm' | 'decline' | 'suggest' | 'arrived' | 'no_show', suggestedTime?: string) => {
    setBusy(true); setError(null)
    try { await apiJson(`/api/vendor-app/vendors/${vendorId}/bookings/${b.id}`, { body: { action, ...(suggestedTime ? { suggestedTime } : {}) } }); onDone() }
    catch (e) { setError(errorText(e, 'en')) } finally { setBusy(false) }
  }
  // Web: A accepts, D declines the request on show.
  const actRef = useRef(act); actRef.current = act
  useEffect(() => {
    if (!keys || !isRequest(b)) return
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      if (e.metaKey || e.ctrlKey || e.altKey || (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) || document.querySelector('[role=dialog]')) return
      if (e.key === 'a' || e.key === 'A') { e.preventDefault(); void actRef.current('confirm') }
      if (e.key === 'd' || e.key === 'D') { e.preventDefault(); if (window.confirm('Decline this request?')) void actRef.current('decline') }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [keys, b])
  const left = leftUntil(b.respondBy)
  const asRow: Row = { id: b.id, name: shortName(b.user.name), partySize: b.partySize, date: b.date, time: b.time, status: b.status }
  return (
    <div className="ui-stack" style={{ gap: 14 }}>
      <div className="ui-between">
        <StatusTag tone={tag.tone}>{tag.text}{isRequest(b) && left ? ` · ${left}` : ''}</StatusTag>
        {onClose && <button type="button" className="ui-iconbtn sm" aria-label="Close" onClick={onClose}>×</button>}
      </div>
      <div className="ui-hstack" style={{ gap: 14 }}>
        <Avatar name={b.user.name} src={b.user.avatarUrl} size={64} />
        <div><h2 className="ui-t1" style={{ fontSize: 26 }}>{shortName(b.user.name)}</h2>{b.priority && <p className="ui-sub">Insider · priority booking</p>}</div>
      </div>
      <List line>
        <div className="ui-row"><span className="ui-small ui-grow">When</span><b>{jmDayLabel(b.date, { weekday: 'short', day: 'numeric', month: 'short' })}, {timeOfB(b)}</b></div>
        <div className="ui-row"><span className="ui-small ui-grow">Party</span><b>{b.partySize === 1 ? '1 person' : `${b.partySize} people`}{b.kind === 'TABLE' ? ' · table' : ''}</b></div>
        {b.note && <div className="ui-row"><span className="ui-small ui-grow">Note</span><b style={{ textAlign: 'right' }}>{b.note}</b></div>}
        <div className="ui-row"><span className="ui-small ui-grow">Payment</span><StatusTag tone={tag.tone === 'req' ? 'here' : tag.tone}>{b.payment === 'DEPOSIT' ? `${money(b.depositCents || b.paidCents)} deposit` : PAYMENT[b.payment] ?? b.payment}</StatusTag></div>
        <div className="ui-row"><span className="ui-small ui-grow">If they cancel</span><b style={{ textAlign: 'right' }}>{RULE[b.rule] ?? b.rule}</b></div>
        {b.code && <div className="ui-row"><span className="ui-small ui-grow">Booking code</span><b className="ui-num">{b.code}</b></div>}
      </List>
      {error && <p role="alert" className="ui-field-error">{error}</p>}
      {isRequest(b) && (
        <>
          <Button block kbd="A" loading={busy} onClick={() => act('confirm')}>Accept booking</Button>
          <div className="ui-hstack">
            <Button className="ui-grow" variant="quiet" onClick={() => setOther(true)}>Suggest a time</Button>
            <Button className="ui-grow" variant="quiet" kbd="D" onClick={() => { if (window.confirm('Decline this request?')) void act('decline') }}>Decline</Button>
          </div>
        </>
      )}
      {b.status === 'CONFIRMED' && (
        <div className="ui-hstack">
          <Button className="ui-grow" loading={busy} onClick={() => act('arrived')}>They’re here</Button>
          {Date.parse(b.date) <= Date.now() && <Button className="ui-grow" variant="quiet" onClick={() => act('no_show')}>No-show</Button>}
        </div>
      )}
      {b.status === 'CONFIRMED' && <p className="ui-small">Arrived and no-shows can be marked until midnight.</p>}
      <Sheet open={other} onClose={() => setOther(false)} title="Suggest a time" sub={`${asRow.name} · ${b.partySize} people`}>
        <OtherTime row={asRow} onPick={iso => { setOther(false); void act('suggest', iso) }} />
      </Sheet>
    </div>
  )
}
