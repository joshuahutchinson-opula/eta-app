// components/booking/BookingCard.tsx — the experience page's side booking
// card on the web (900 px and wider): date and guests, start times with
// spots left, the price breakdown and points, Book, Split with the crew, and
// the cancellation line. It runs the same useBookingFlow as the phone's
// BookingSheet and pays through the same onConfirm.
'use client'

import Link from 'next/link'
import type { ReactNode } from 'react'
import Icon from '@/lib/icons'
import Price from '@/components/Price'
import ComingSoon from '@/components/ComingSoon'
import { Button, Card, Chip, IconButton } from '@/components/ui'
import { useLang } from '@/lib/i18n-client'
import { jamaicaToday } from '@/lib/pricing'
import { TIER_SUMMARY_KEY } from '@/lib/cancellation'
import { timeLabel, useBookingFlow, type BookingDetails, type BookingResult } from './useBookingFlow'

function dayLabel(date: string): string {
  const d = new Date(`${date}T12:00:00Z`)
  return Number.isNaN(d.getTime()) ? date : d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
}

export default function BookingCard({ unitPrice, rating, reviewCount, startTimes = [], maxPartySize, defaultPartySize = 1, experienceId, cancellationTier, cancellationNote, onConfirm, onDone, onSplit, splitting, actionError, extra }: {
  unitPrice: number
  rating?: number | null
  reviewCount?: number
  startTimes?: string[]
  maxPartySize?: number | null
  defaultPartySize?: number
  experienceId: string
  cancellationTier?: string | null
  cancellationNote?: string | null
  onConfirm: (details: BookingDetails) => Promise<BookingResult>
  onDone: (result: BookingResult) => void
  /** Split with the crew: everyone pays their own share through the crew trip. */
  onSplit: () => void
  splitting: boolean
  actionError?: string | null
  /** Save and share buttons under the card. */
  extra?: ReactNode
}) {
  const { t } = useLang()
  const f = useBookingFlow({ active: true, unitPrice, startTimes, maxPartySize, defaultPartySize, experienceId, cancellationTier, onConfirm })
  const people = f.seats === 1 ? '1 person' : `${f.seats} people`
  const when = [dayLabel(f.date), f.time ? timeLabel(f.time).toLowerCase() : null].filter(Boolean).join(' ')

  const book = () => { if (f.validate()) f.pay() }

  if (f.step === 'done') return (
    <Card pad className="xe-book bc-card">
      <span className="bc-done-icon" aria-hidden="true"><Icon name="check" size={24} /></span>
      <h2 className="bc-done-t" role="status">You’re booked: {when}, {people} · paid</h2>
      <p className="ui-small">{t('m.book.bookedBody')}</p>
      <div className="xe-acts">
        <Button variant="outline" size="md" icon="ticket" href="/bookings">View booking</Button>
        {f.result.transactionId && <Button variant="outline" size="md" icon="receipt" href={`/receipt/${f.result.transactionId}`}>{t('m.book.receipt')}</Button>}
      </div>
      <Button size="lg" className="xe-wide" onClick={() => onDone(f.result)}>{t('m.book.continue')}</Button>
    </Card>
  )

  return (
    <Card pad className="xe-book bc-card">
      <div className="xe-price">
        <span><Price usd={unitPrice} className="xe-price-n" /> <small>{t('exp.perPerson')}</small></span>
        {rating ? <span className="xe-rate"><Icon name="star" size={14} /> {rating}{reviewCount ? ` · ${reviewCount}` : ''}</span> : null}
      </div>

      <div className="bc-box">
        <label className="bc-cell">
          <span className="bc-k">{t('m.book.date')}</span>
          <input type="date" className="bc-date" min={jamaicaToday()} value={f.date} onChange={e => f.setDate(e.target.value)} />
        </label>
        <div className="bc-cell">
          <span className="bc-k" id="bc-guests">Guests</span>
          <span className="bc-step" role="group" aria-labelledby="bc-guests">
            <IconButton icon="minus" size="sm" label={t('m.book.fewer')} disabled={f.party <= 1} onClick={() => f.setParty(p => Math.max(1, p - 1))} />
            <b aria-live="polite">{people}</b>
            <IconButton icon="plus" size="sm" label={t('m.book.more')} disabled={f.party >= f.max} onClick={() => f.setParty(p => Math.min(f.max, p + 1))} />
          </span>
        </div>
      </div>

      {startTimes.length > 0 && (
        <div className="bc-times" role="group" aria-label={t('m.book.time')} aria-busy={f.slots === null}>
          {startTimes.map(st => {
            const note = f.slotNote(st)
            return (
              <Chip key={st} on={f.time === st} disabled={f.unavailable(st)} onClick={() => f.setTime(st)} className="bc-time">
                <span>{timeLabel(st).toLowerCase()}</span>{note && <small>{note}</small>}
              </Chip>
            )
          })}
        </div>
      )}

      <div className="bc-lines">
        <div><span><Price usd={unitPrice} className="" /> × {f.seats}</span><Price usd={f.price.subtotal} /></div>
        {f.price.fees > 0 && <div><span>{t('m.book.fees')}</span><Price usd={f.price.fees} /></div>}
        <div><span>Points you’ll earn</span><b className="bc-pts">+{f.points.toLocaleString('en-US')}</b></div>
        <div className="bc-total"><b>Total from wallet</b><b><Price usd={f.due} /></b></div>
        {f.signedIn && f.wallet !== null && <div className={f.short ? 'bc-short' : 'ui-small'}><span>{t('m.book.walletBalance')}</span><Price usd={f.wallet} /></div>}
      </div>

      {(f.error || actionError) && <p role="alert" className="xe-err">{f.error ?? actionError}</p>}
      {f.signedIn && !f.verified && !f.soon && <p role="alert" className="xe-err">{t('m.book.verifyFirst')}</p>}

      {!f.signedIn ? (
        <Button size="lg" className="xe-wide" href={`/login?next=${encodeURIComponent(`/experiences/${experienceId}`)}`}>{t('m.profile.login')}</Button>
      ) : (
        <Button size="lg" className="xe-wide" loading={f.paying} disabled={!f.verified || f.short || Boolean(f.soon) || (startTimes.length > 0 && !f.time)} onClick={book}>
          Book {when} for {f.seats}
        </Button>
      )}
      {f.signedIn && (f.soon || f.short) && <ComingSoon k={f.soon ?? 'm.soon.payments'} />}
      <Button variant="quiet" size="lg" icon="users" className="xe-wide" loading={splitting} onClick={onSplit}>Split with the crew</Button>

      <p className="ui-small xe-cancel">
        {t(TIER_SUMMARY_KEY[f.tier])}{cancellationNote ? ` ${t('m.cancel.vendorNote', { note: cancellationNote })}` : ''}{' '}
        <Link href="/policies/cancellation" className="ui-link">{t('m.cancel.fullPolicy')}</Link>
      </p>
      {extra}
    </Card>
  )
}
