'use client'

// Shared by Today, Show QR, Calendar and the booking screens.
import { useState } from 'react'
import type { TodayRow } from '@/lib/booking-offline'
import { Button, Chip, Chips, Field, type Tone } from '@/components/ui'
import { jmClock, jmDayKey, jmDayLabel } from './biz-ui'

export interface Payment { id: string; type: 'PAYMENT' | 'REFUND'; amountCents: number; tipCents: number; guest: string; at: string; staff: string | null; billId?: string | null; refundOfId: string | null }
export interface Row { id: string; code?: string | null; name: string; partySize: number; date: string; time: string | null; status: string; priority?: boolean; note?: string | null; tier?: string; proof?: TodayRow['proof']; dueCents?: number; paidCents?: number; respondBy?: string | null }
export type Check = { valid: true; status: TodayRow['proof']; paidCents: number; dueCents: number; name: string; offline?: boolean } | { valid: false; message: string; offline?: boolean }
export interface Today { at: string; state: string; closedToday: boolean; paymentsLive: boolean; payments: Payment[]; requests: Row[]; bookings: Row[]; reservations: Row[]; events: Array<{ id: string; title: string; startAt: string; sold: number; checkedIn: number }> }

export function chime(kind: 'paid' | 'request' = 'paid') {
  try {
    if (localStorage.getItem('eta_biz_sound') === 'off') return
    const ctx = new AudioContext()
    const notes = kind === 'paid' ? [880, 1320] : [660]
    notes.forEach((f, i) => {
      const o = ctx.createOscillator(); const g = ctx.createGain()
      o.frequency.value = f; o.connect(g); g.connect(ctx.destination)
      g.gain.setValueAtTime(kind === 'paid' ? 0.2 : 0.08, ctx.currentTime + i * 0.15); g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.15 + 0.3)
      o.start(ctx.currentTime + i * 0.15); o.stop(ctx.currentTime + i * 0.15 + 0.3)
    })
  } catch { /* no sound */ }
}

/** The payment status of a booking, always as a word. */
export function statusOf(r: Row, money: (c: number) => string): { text: string; tone: Tone } {
  if (r.status === 'COMPLETED') return { text: 'Here', tone: 'ok' }
  if (r.status === 'NO_SHOW') return { text: 'No-show', tone: 'bad' }
  if (r.proof === 'PAID_IN_FULL') return { text: 'Paid', tone: 'ok' }
  if (r.proof === 'DEPOSIT') return { text: `${money(r.dueCents ?? 0)} due`, tone: 'due' }
  if (r.proof === 'PAY_AT_PLACE') return { text: 'Pay here', tone: 'here' }
  return { text: 'Booked', tone: 'here' }
}


/** Quick picks around the asked time, or type one. */
export function OtherTime({ row, onPick }: { row: Row; onPick: (iso: string) => void }) {
  const base = row.time ?? jmClock(row.date)
  const [h, m] = (row.time ?? new Date(row.date).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Jamaica' })).split(':').map(Number)
  const picks = [-60, -30, 30, 60, 90].map(d => { const t = h * 60 + m + d; return `${String(Math.floor(t / 60) % 24).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}` })
  const [typed, setTyped] = useState('')
  const day = new Date(row.date).toLocaleDateString('en-CA', { timeZone: 'America/Jamaica' })
  const iso = (t: string) => new Date(`${day}T${t.padStart(5, '0')}:00-05:00`).toISOString()
  const label = (t: string) => new Date(`2000-01-01T${t}:00`).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).toLowerCase()
  return (
    <div className="ui-stack tight">
      <span className="ui-small">They asked for {base}. The guest sees your time and can book it in one tap.</span>
      <Chips>{picks.map(t => <Chip key={t} onClick={() => onPick(iso(t))}>{label(t)}</Chip>)}</Chips>
      <div className="ui-hstack">
        <Field className="ui-grow" type="time" label="Or pick a time" value={typed} onChange={e => setTyped(e.target.value)} />
        <Button size="md" style={{ alignSelf: 'flex-end', height: 52 }} disabled={!typed} onClick={() => onPick(iso(typed))}>Send</Button>
      </div>
    </div>
  )
}


/** Sales wait 7 days (the refund window), then go out with the next Monday payout. */
export function payoutDay(paidAt: string): string {
  const key = jmDayKey(new Date(Date.parse(paidAt) + 7 * 86_400_000))
  const noon = new Date(`${key}T12:00:00Z`)
  const toMonday = (8 - noon.getUTCDay()) % 7
  return jmDayLabel(new Date(noon.getTime() + toMonday * 86_400_000 + 5 * 3_600_000))
}
