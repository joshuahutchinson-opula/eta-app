// components/RecapView.tsx — a trip recap: the map of everywhere they went,
// the numbers, and the places and bookings in order. Used by /recap (yours,
// with Share) and /recap/<token> (the shared, read-only link).
'use client'

import dynamic from 'next/dynamic'
import Link from 'next/link'
import Icon from '@/lib/icons'
import { useLang } from '@/lib/i18n-client'
import { useLabels } from '@/lib/labels'
import { cityName, townFor } from '@/lib/regions'
import type { TripRecapData } from '@/lib/trip-recap'
import type { ReactNode } from 'react'
import Img from '@/components/Img'
import { Card } from '@/components/ui'
import { spotMedia } from '@/lib/spot-media'

const PassportMap = dynamic(() => import('@/components/PassportMap'), { ssr: false })

/**
 * web: the 900 px layout (a photo hero, four numbers, the map beside the
 * places, and `cta` as the closing banner).
 */
export default function RecapView({ recap, linkPlaces = true, web, eyebrow, cta }: { recap: TripRecapData; linkPlaces?: boolean; web?: boolean; eyebrow?: string; cta?: ReactNode }) {
  const { t, lang } = useLang()
  const labels = useLabels()
  const locale = lang === 'en' ? 'en-US' : lang
  const day = (iso: string) => new Date(iso).toLocaleDateString(locale, { month: 'short', day: 'numeric', timeZone: 'America/Jamaica' })
  const center = townFor(recap.places[0]?.city ?? 'NEGRIL')
  const stat = (value: number, label: string) => (
    <div className="card" style={{ padding: '14px 8px', textAlign: 'center', cursor: 'default' }}>
      <p className="num-font" style={{ fontSize: '22px', fontWeight: 700, color: 'var(--label-primary)' }}>{value}</p>
      <p style={{ fontSize: '11px', fontWeight: 600, color: 'var(--label-secondary)', textTransform: 'uppercase', letterSpacing: '0.5px', marginTop: '2px' }}>{label}</p>
    </div>
  )

  if (web) {
    const dayN = (iso: string) => Math.max(1, Math.floor((Date.parse(iso) - Date.parse(recap.start)) / 86400000) + 1)
    const range = `${new Date(recap.start).toLocaleDateString('en-GB', { day: 'numeric', timeZone: 'America/Jamaica' })} – ${new Date(recap.end).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'America/Jamaica' })}`
    return (
      <>
        <section className="rc-hero">
          <Img src={spotMedia('boobyCay').photo} alt="" width={1600} height={600} sizes="100vw" priority />
          <span className="gd-shade" />
          <div className="rc-hero-t gw-page">
            <p className="gd-eyebrow">{eyebrow ?? 'Trip recap'}</p>
            <h1>{t('m.recap.headline', { name: recap.name })}</h1>
            <p>{range} · {t('m.recap.sub', { days: recap.days, towns: recap.towns.map(cityName).join(', ') || '—' })}</p>
          </div>
        </section>
        <div className="gw-page rc-body">
          <div className="pp-stats">
            <Card pad className="pp-stat"><b className="num">{recap.counts.places}</b><small>{t('m.passport.places')}</small></Card>
            <Card pad className="pp-stat"><b className="num">{recap.counts.visits}</b><small>visits</small></Card>
            <Card pad className="pp-stat"><b className="num">{recap.counts.booked}</b><small>{t('m.recap.booked')}</small></Card>
            <Card pad className="pp-stat"><b className="num">{recap.pointsEarned.toLocaleString('en-US')}</b><small>points earned</small></Card>
          </div>
          <div className="rc-grid">
            <div className="ui-card pp-map rc-map">
              {recap.places.length ? <PassportMap places={recap.places} center={[center.lat, center.lng]} /> : (
                <div className="empty-state" style={{ height: '100%', justifyContent: 'center' }}><Icon name="compass" size={28} style={{ color: 'var(--label-tertiary)' }} /><p>{t('m.recap.empty')}</p></div>
              )}
            </div>
            <div className="rc-places">
              {recap.places.map(p => {
                const inner = <><span className="rc-pi"><Icon name={p.kind === 'photospot' ? 'camera' : 'mapPin'} size={18} /></span><span className="tp-t"><b>{p.name}</b><small>Day {dayN(p.at)} · {p.category ? `${labels.category(p.category)} · ` : ''}{cityName(p.city)}</small></span></>
                return linkPlaces
                  ? <Link key={`${p.kind}${p.id}`} href={p.kind === 'vendor' ? `/vendor/${p.id}` : `/photospot/${p.id}`} className="ui-card rc-place">{inner}</Link>
                  : <div key={`${p.kind}${p.id}`} className="ui-card rc-place">{inner}</div>
              })}
              {recap.booked.map((b, i) => (
                <div key={`b${i}`} className="ui-card rc-place"><span className="rc-pi"><Icon name="ticket" size={18} /></span><span className="tp-t"><b>{b.name}</b><small>Day {dayN(b.date)} · {day(b.date)}</small></span></div>
              ))}
            </div>
          </div>
          {cta && <div className="rc-cta">{cta}</div>}
        </div>
      </>
    )
  }

  return (
    <>
      <p className="section-eyebrow">{day(recap.start)} – {day(recap.end)}</p>
      <h1 style={{ fontSize: '28px', fontWeight: 800, letterSpacing: '-0.02em', color: 'var(--label-primary)', marginBottom: '4px' }}>{t('m.recap.headline', { name: recap.name })}</h1>
      <p style={{ fontSize: '15px', color: 'var(--label-secondary)', marginBottom: '16px' }}>
        {t('m.recap.sub', { days: recap.days, towns: recap.towns.map(cityName).join(', ') || '—' })}
      </p>

      <div className="card" style={{ position: 'relative', height: '260px', overflow: 'hidden', marginBottom: '12px', cursor: 'default' }}>
        {recap.places.length ? <PassportMap places={recap.places} center={[center.lat, center.lng]} /> : (
          <div className="empty-state" style={{ height: '100%', justifyContent: 'center' }}><Icon name="compass" size={28} style={{ color: 'var(--label-tertiary)' }} /><p>{t('m.recap.empty')}</p></div>
        )}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '8px', marginBottom: '24px' }}>
        {stat(recap.counts.places, t('m.passport.places'))}
        {stat(recap.counts.booked, t('m.recap.booked'))}
        {stat(recap.pointsEarned, t('m.rewards.points'))}
      </div>

      {recap.places.length > 0 && (
        <>
          <div className="section-header"><div className="section-heading"><span className="section-title">{t('m.recap.wentTo')}</span></div></div>
          <div className="card" style={{ padding: '4px 16px', marginBottom: '24px', cursor: 'default' }}>
            {recap.places.map((p, i) => {
              const row = (
                <>
                  <Icon name={p.kind === 'photospot' ? 'camera' : 'mapPin'} size={16} style={{ color: 'var(--rum-text)', flexShrink: 0 }} />
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span style={{ display: 'block', fontSize: '15px', fontWeight: 600, color: 'var(--label-primary)' }}>{p.name}</span>
                    <span style={{ display: 'block', fontSize: '12px', color: 'var(--label-secondary)' }}>{p.category ? `${labels.category(p.category)} · ` : ''}{cityName(p.city)}</span>
                  </span>
                  <span className="num-font" style={{ fontSize: '12px', color: 'var(--label-secondary)' }}>{day(p.at)}</span>
                </>
              )
              const style: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: '12px', padding: '12px 0', borderBottom: i < recap.places.length - 1 ? '0.5px solid var(--separator)' : 'none', textDecoration: 'none' }
              return linkPlaces
                ? <Link key={`${p.kind}${p.id}`} href={p.kind === 'vendor' ? `/vendor/${p.id}` : `/photospot/${p.id}`} style={style}>{row}</Link>
                : <div key={`${p.kind}${p.id}`} style={style}>{row}</div>
            })}
          </div>
        </>
      )}

      {recap.booked.length > 0 && (
        <>
          <div className="section-header"><div className="section-heading"><span className="section-title">{t('m.recap.bookedTitle')}</span></div></div>
          <div className="card" style={{ padding: '4px 16px', marginBottom: '24px', cursor: 'default' }}>
            {recap.booked.map((b, i) => (
              <div key={i} style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '12px 0', borderBottom: i < recap.booked.length - 1 ? '0.5px solid var(--separator)' : 'none' }}>
                <Icon name="ticket" size={16} style={{ color: 'var(--rum-text)' }} />
                <span style={{ flex: 1, fontSize: '15px', fontWeight: 600, color: 'var(--label-primary)' }}>{b.name}</span>
                <span className="num-font" style={{ fontSize: '12px', color: 'var(--label-secondary)' }}>{day(b.date)}</span>
              </div>
            ))}
          </div>
        </>
      )}
    </>
  )
}
