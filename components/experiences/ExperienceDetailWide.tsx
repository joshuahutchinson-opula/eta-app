// components/experiences/ExperienceDetailWide.tsx — one experience from 900 px
// wide (docs/mockups/redesign/GuestWebExperience.dc.html): back link, tags,
// name and line, a photo mosaic, then the route (stops beside the map), what's
// included / meeting point / cancellation as cards and the reviews, with the
// price and Book card sticky on the right. Booking itself still opens the
// BookingSheet (date, guests, time, payment) the phone uses.
'use client'

import type { ReactNode } from 'react'
import Link from 'next/link'
import dynamic from 'next/dynamic'
import Icon from '@/lib/icons'
import Img from '@/components/Img'
import Price from '@/components/Price'
import ComingSoon from '@/components/ComingSoon'
import ReportButton from '@/components/ReportButton'
import { Avatar, Button, Card, StatusTag } from '@/components/ui'
import { useLang } from '@/lib/i18n-client'
import { parseTier, TIER_SUMMARY_KEY } from '@/lib/cancellation'
import { shortDuration } from '@/lib/plan'
import type { DetailData } from './ExperienceDetailView'

const RouteMap = dynamic(() => import('@/components/RouteMap'), { ssr: false })

export default function DetailWide({ data, placed, fallbackCenter, photos, openPhotos, saved, onToggleSave, onShare, shareCopied, onBook, onPlanWithCrew, planning, actionError, bookSoon, backFallback, onBack, dialogs, bookCard }: {
  data: DetailData
  placed: boolean
  fallbackCenter: [number, number]
  photos: string[]
  openPhotos: (i: number) => void
  saved: boolean | null
  onToggleSave: (() => void) | null
  onShare: () => void
  shareCopied: boolean
  onBook: () => void
  onPlanWithCrew: () => void
  planning: boolean
  actionError: string | null
  bookSoon: boolean
  backFallback?: string
  onBack?: () => void
  dialogs: ReactNode
  bookCard?: ReactNode
}) {
  const { t } = useLang()
  const tiles = photos.slice(1, 5)
  const line = data.tagline || [shortDuration(data.minutes), data.stops.length > 1 ? t('m.exp.stops', { n: data.stops.length }) : null].filter(Boolean).join(' · ')
  const meeting = data.meeting?.text ?? null
  const cancel = data.cancellation ? t(TIER_SUMMARY_KEY[parseTier(data.cancellation.tier)]) : null

  return (
    <main className="xe">
      <div className="gw-page">
        {onBack
          ? <button type="button" className="xe-back" onClick={onBack}><Icon name="chevronLeft" size={16} /> {t('m.mo.title')}</button>
          : <Link href={backFallback ?? '/experiences'} className="xe-back"><Icon name="chevronLeft" size={16} /> {t('m.mo.title')}</Link>}

        {data.tags && data.tags.length > 0 && <div className="xe-tags">{data.tags.map(x => <StatusTag key={x} tone="req">{x}</StatusTag>)}</div>}
        <h1 className="xe-h1">{data.name}</h1>
        {line && <p className="xe-line">{line}</p>}

        <div className={`xe-mosaic n${Math.min(tiles.length, 4)}`}>
          <button type="button" className="xe-ph big" onClick={() => openPhotos(0)} aria-label={t('m.exp.gallery')}>
            {data.image && <Img src={data.image} alt="" width={1200} height={900} sizes="50vw" priority />}
          </button>
          {tiles.map((src, i) => (
            <button key={src + i} type="button" className="xe-ph" onClick={() => openPhotos(i + 1)} aria-label={t('m.exp.photoN', { n: i + 2 })}>
              <Img src={src} alt="" width={600} height={460} sizes="25vw" />
              {i === tiles.length - 1 && photos.length > 1 && <span className="xe-all"><Icon name="image" size={14} /> All {photos.length} photos</span>}
            </button>
          ))}
        </div>

        <div className="xe-cols">
          <div className="xe-main">
            {data.host && (
              <Card className="xe-host" href={`/vendor/${data.host.id}`}>
                <Avatar name={data.host.name} src={data.host.image} size={48} />
                <span className="xe-host-t"><b>Hosted by {data.host.name}</b><small>Your host meets you at the first stop</small></span>
                {data.host.isPremium && <StatusTag tone="ok">{t('common.premium')}</StatusTag>}
              </Card>
            )}

            {data.stops.length > 0 && (
              <section>
                <h2 className="xe-h2">{t('m.xd.theRoute')}</h2>
                <div className={`xe-route${placed ? '' : ' solo'}`}>
                  <ol className="xe-stops">
                    {data.stops.map((s, i) => {
                      const href = s.type === 'vendor' ? `/vendor/${s.id}` : s.type === 'photospot' ? `/photospot/${s.id}` : null
                      const body = (
                        <>
                          <span className="xe-n num">{i + 1}</span>
                          <span className="xe-stop-t"><b>{s.name}</b>{s.minutes ? <small>{t('m.exp.minutes', { n: s.minutes })}</small> : null}</span>
                        </>
                      )
                      return <li key={`${s.id}-${i}`}>{href ? <Link href={href}>{body}</Link> : <div>{body}</div>}</li>
                    })}
                  </ol>
                  {placed && <div className="xe-map"><RouteMap stops={data.stops} fallbackCenter={fallbackCenter} interactive label={t('m.exp.stops', { n: data.stops.length })} /></div>}
                </div>
              </section>
            )}

            <div className="xe-info">
              {data.included.length > 0 && <Card pad className="xe-fact"><Icon name="check" size={18} /><span><b>{t('m.exp.included')}</b><small>{data.included.join(', ')}</small></span></Card>}
              {(meeting || data.meeting) && <Card pad className="xe-fact"><Icon name="mapPin" size={18} /><span><b>{t('m.exp.meetingPoint')}</b><small>{meeting ?? t('m.common.notListed')}</small></span></Card>}
              {cancel && <Card pad className="xe-fact"><Icon name="clock" size={18} /><span><b>{t('m.exp.cancellation')}</b><small>{cancel}{data.cancellation?.note ? ` ${t('m.cancel.vendorNote', { note: data.cancellation.note })}` : ''}</small></span></Card>}
              {data.whatToBring.length > 0 && <Card pad className="xe-fact"><Icon name="bookmark" size={18} /><span><b>{t('m.exp.whatToBring')}</b><small>{data.whatToBring.join(', ')}</small></span></Card>}
              {data.accessibilityNotes && <Card pad className="xe-fact"><Icon name="users" size={18} /><span><b>{t('m.exp.accessibility')}</b><small>{data.accessibilityNotes}</small></span></Card>}
            </div>

            {data.reviewCount > 0 && (
              <section>
                <div className="xe-rev-head">
                  <h2 className="xe-h2">★ {data.rating ?? ''} · {data.reviewCount} reviews</h2>
                  {data.reviewsHref && <Link href={data.reviewsHref} className="wh-more">All reviews</Link>}
                </div>
                <div className="xe-revs">
                  {data.reviews.slice(0, 4).map(r => (
                    <Card key={r.id} pad className="xe-rev">
                      <div className="xe-rev-who">
                        <Avatar name={r.user.name} src={r.user.avatarUrl} size={32} />
                        <b>{r.user.name}</b>
                        <span className="xe-stars" aria-label={t('m.review.stars', { n: r.rating })}>{'★'.repeat(r.rating)}</span>
                      </div>
                      {r.comment && <p>{r.comment}</p>}
                      <div className="xe-rev-report"><ReportButton targetType="REVIEW" targetId={r.id} /></div>
                    </Card>
                  ))}
                </div>
              </section>
            )}
          </div>

          <aside className="xe-side">
            {bookCard ?? (<Card pad className="xe-book">
              <div className="xe-price">
                <span><Price usd={data.price} className="xe-price-n" /> <small>{data.estimate ? t('m.xd.estPerPerson') : t('exp.perPerson')}</small></span>
                {data.rating ? <span className="xe-rate"><Icon name="star" size={14} /> {data.rating} · {data.reviewCount}</span> : null}
              </div>
              {actionError && <p role="alert" className="xe-err">{actionError}</p>}
              <Button size="lg" className="xe-wide" disabled={bookSoon} onClick={onBook}>{t('m.detail.book')}</Button>
              {bookSoon && <ComingSoon />}
              <Button variant="quiet" size="lg" icon="users" className="xe-wide" loading={planning} onClick={onPlanWithCrew}>{t('m.detail.planWithCrew')}</Button>
              {cancel && <p className="ui-small xe-cancel">{cancel}</p>}
              <div className="xe-acts">
                {onToggleSave && <Button variant="outline" size="sm" icon="heart" aria-pressed={Boolean(saved)} onClick={onToggleSave}>{saved ? t('m.saved.unsave') : t('m.saved.save')}</Button>}
                <Button variant="outline" size="sm" icon="share" onClick={onShare}>{shareCopied ? t('m.events.linkCopied') : t('m.events.share')}</Button>
              </div>
            </Card>)}
          </aside>
        </div>
      </div>
      {dialogs}
    </main>
  )
}
