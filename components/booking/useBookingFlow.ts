// components/booking/useBookingFlow.ts — the booking logic behind the phone's
// BookingSheet and the web's side BookingCard: date, start time and party
// size; per-slot capacity; the price breakdown and what's due; the wallet,
// sign-in, email and payments checks; and paying through the page's
// onConfirm. Both layouts call this, so they book the same way.
'use client'

import { useEffect, useState } from 'react'
import { useErrorText, useLang } from '@/lib/i18n-client'
import { getAuthToken, getCurrentUser, isVerified, setCurrentUser } from '@/lib/auth-client'
import { jamaicaDateTime, jamaicaToday, priceBreakdown } from '@/lib/pricing'
import { readPlanDay } from '@/lib/trip-mode'
import { parseTier } from '@/lib/cancellation'
import { hapticBookingConfirmed, triggerHaptic } from '@/lib/haptics'
import { useFlags } from '@/lib/flags-client'
import { EARN } from '@/lib/earn-config'
import type { SlotState } from '@/lib/slots'

export interface BookingDetails {
  date: string
  time: string | null
  partySize: number
}

export interface BookingResult {
  bookingId?: string | null
  transactionId?: string | null
  walletBalance?: number | null
}

export interface BookingFlowInput {
  /** The sheet passes its open state; the always-visible web card passes true. */
  active: boolean
  unitPrice: number
  startTimes?: string[]
  maxPartySize?: number | null
  defaultPartySize?: number
  experienceId?: string | null
  cancellationTier?: string | null
  fixedWhen?: { date: string; label: string } | null
  chargeNow?: number | null
  split?: { members: number; on: boolean; onToggle: (on: boolean) => void } | null
  onConfirm: (details: BookingDetails) => Promise<BookingResult>
}

export function timeLabel(hhmm: string): string {
  const [h, m] = hhmm.split(':').map(Number)
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`
}

/** True when that start time today (Jamaica time) has already gone. */
export function passedToday(date: string, time: string): boolean {
  if (date !== jamaicaToday()) return false
  const start = jamaicaDateTime(date, time)
  return Boolean(start && start.getTime() <= Date.now())
}

export function useBookingFlow({ active, unitPrice, startTimes = [], maxPartySize, defaultPartySize = 1, experienceId, cancellationTier, fixedWhen, chargeNow, split, onConfirm }: BookingFlowInput) {
  const { t } = useLang()
  const errorText = useErrorText()
  const flags = useFlags()
  const tickets = Boolean(fixedWhen)
  const [step, setStep] = useState<'details' | 'pay' | 'done'>('details')
  const [date, setDate] = useState(jamaicaToday())
  const [time, setTime] = useState<string>(startTimes[0] ?? '10:00')
  const [party, setParty] = useState(defaultPartySize)
  const [wallet, setWallet] = useState<number | null>(null)
  const [paying, setPaying] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<BookingResult>({})
  const [slots, setSlots] = useState<SlotState[] | null>(null)
  const [verified, setVerified] = useState(true)
  const max = maxPartySize ?? 20

  useEffect(() => {
    if (!active) return
    setStep('details')
    setError(null)
    setParty(Math.min(max, Math.max(1, defaultPartySize)))
    setDate(fixedWhen ? fixedWhen.date : readPlanDay() ?? jamaicaToday())
    const user = getCurrentUser()
    setWallet(user?.walletBalance ?? null)
    setVerified(!user || isVerified(user))
    const token = getAuthToken()
    if (token) {
      fetch('/api/auth/verify', { method: 'POST', headers: { Authorization: `Bearer ${token}` } })
        .then(r => (r.ok ? r.json() : null))
        .then(d => { if (d?.user) { setCurrentUser(d.user); setWallet(d.user.walletBalance); setVerified(isVerified(d.user)) } })
        .catch(() => {})
    }
    // Reset only when the sheet opens (or the card mounts).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active])

  // Per-slot capacity for the picked date.
  useEffect(() => {
    if (!active || !experienceId || tickets || startTimes.length === 0) { setSlots(null); return }
    let cancelled = false
    setSlots(null)
    fetch(`/api/experiences/${experienceId}/availability?date=${date}`)
      .then(r => (r.ok ? r.json() : null))
      .then(d => { if (!cancelled) setSlots(Array.isArray(d?.slots) ? d.slots : []) })
      .catch(() => { if (!cancelled) setSlots([]) })
    return () => { cancelled = true }
  }, [active, experienceId, date, tickets, startTimes.length])

  const splitOn = Boolean(split?.on && split.members > 1)
  const seats = splitOn ? split!.members : party
  const slotFor = (st: string) => slots?.find(s => s.time === st)
  const unavailable = (st: string) => {
    const s = slotFor(st)
    return passedToday(date, st) || Boolean(s && (s.soldOut || s.closed || (s.left !== null && s.left < seats)))
  }

  // Keep the picked time valid as the date, party size or availability change.
  useEffect(() => {
    if (!active || tickets || startTimes.length === 0) return
    if (!time || unavailable(time) || !startTimes.includes(time)) setTime(startTimes.find(st => !unavailable(st)) ?? '')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, date, party, slots])

  const price = priceBreakdown(unitPrice, seats)
  const signedIn = Boolean(getCurrentUser())
  const due = splitOn ? priceBreakdown(unitPrice, 1).total : chargeNow ?? price.total
  const short = wallet !== null && wallet < due
  const tier = parseTier(cancellationTier)
  // Paid bookings wait for real payments; anything that needs a verified email waits for email.
  const soon = (due > 0 && !flags.paymentsLive) ? 'm.soon.payments' as const : !flags.emailLive ? 'm.soon' as const : null
  /** The base points the booking earns (the book route's rule; boosts can add more). */
  const points = Math.floor(price.subtotal) * EARN.bookingPerDollar

  /** The checks before paying; false (with error set) when something's missing. */
  const validate = (): boolean => {
    if (!tickets) {
      if (startTimes.length > 0 && !time) { setError(t('m.book.pickTime')); return false }
      if (time && passedToday(date, time)) { setError(t('m.book.timePassed')); return false }
    }
    setError(null)
    return true
  }

  const toPay = () => {
    if (!validate()) return
    triggerHaptic('light')
    setStep('pay')
  }

  const pay = async () => {
    setPaying(true)
    setError(null)
    try {
      const r = await onConfirm({ date, time: tickets ? null : time || null, partySize: seats })
      if (typeof r.walletBalance === 'number') {
        const u = getCurrentUser()
        if (u) setCurrentUser({ ...u, walletBalance: r.walletBalance })
      }
      setResult(r)
      hapticBookingConfirmed()
      setStep('done')
    } catch (e) {
      setError(errorText(e))
    } finally {
      setPaying(false)
    }
  }

  const slotNote = (st: string) => {
    if (passedToday(date, st)) return t('m.book.passed')
    const s = slotFor(st)
    if (!s) return null
    if (s.soldOut || s.closed) return t('m.book.soldOut')
    if (s.left === null) return null
    if (s.left < seats) return t('m.book.tooFew', { n: seats })
    return s.left === 1 ? t('m.book.oneSpotLeft') : s.left <= 10 ? t('m.book.spotsLeft', { n: s.left }) : null
  }

  return {
    tickets, step, setStep, date, setDate, time, setTime, party, setParty, max, wallet, paying, error, setError, result, slots, verified,
    splitOn, seats, unavailable, slotNote, price, signedIn, due, short, tier, soon, points, validate, toPay, pay
  }
}
