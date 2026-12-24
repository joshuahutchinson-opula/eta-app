// components/market/StayWide.tsx — a stay from 900 px wide
// (docs/mockups/redesign/GuestWebStay.dc.html): back to Stays, name and line,
// Share, a photo mosaic, the description, what's here, room views and places
// around it, with "Book directly" sticky on the right. ETA doesn't sell
// stays: every button goes straight to the property.
'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import Icon from '@/lib/icons'
import Img from '@/components/Img'
import Price from '@/components/Price'
import { SaveHeart } from '@/components/home/bits'
import { Button, Card, StatusTag } from '@/components/ui'
import { useLang } from '@/lib/i18n-client'
import { useLabels } from '@/lib/labels'
import { formatCity } from '@/lib/format'
import { shareOrCopy } from '@/lib/share'
import { haversineKm } from '@/lib/routing'

interface Stay {
  id: string; name: string; type: string; googleStars: number; description: string; amenities: string[]
  city: string; lat: number; lng: number; roomViews: string[]; nightlyPrice: number | null; maxGuests: number | null
  partner: { code: string; name: string } | null
}
interface Contact { key: string; icon: string; label: string; href: string; primary?: boolean }
interface Near { id: string; name: string; category: string; neighborhood: string | null; lat: number | null; lng: number | null; images?: string[]; isPremium?: boolean }

export default function StayWide({ accom, photos, contacts, directions }: { accom: Stay; photos: string[]; contacts: Contact[]; directions: string | null }) {
  const { t } = useLang()
  const labels = useLabels()
  const [copied, setCopied] = useState(false)
  const [near, setNear] = useState<Array<Near & { km: number }>>([])
  useEffect(() => {
    let off = false
    fetch(`/api/vendors?city=${accom.city}`).then(r => (r.ok ? r.json() : [])).then((d: Near[]) => {
      if (off || !Array.isArray(d)) return
      setNear(d.filter(v => v.lat != null && v.lng != null && v.name !== accom.name)
        .map(v => ({ ...v, km: haversineKm({ lat: accom.lat, lng: accom.lng }, { lat: v.lat!, lng: v.lng! }) }))
        .sort((a, b) => a.km - b.km).slice(0, 3))
    }).catch(() => {})
    return () => { off = true }
  }, [accom.city, accom.lat, accom.lng, accom.name])

  const share = async () => { if ((await shareOrCopy({ title: accom.name, url: window.location.href })) === 'copied') { setCopied(true); setTimeout(() => setCopied(false), 2000) } }
  const tiles = photos.slice(1, 3)
  const primary = contacts.find(c => c.primary)
  const others = contacts.filter(c => !c.primary)
  const open = (c: Contact) => ({ href: c.href, target: c.key === 'web' || c.key === 'wa' ? '_blank' : undefined, rel: 'noopener noreferrer' })

  return (
    <main className="xe">
      <div className="gw-page">
        <Link href="/marketplace#mk-shop" className="xe-back"><Icon name="chevronLeft" size={16} /> {t('m.mk.stays')}</Link>
        <div className="xr-head">
          <div>
            <h1 className="xe-h1">{accom.name}</h1>
            <p className="xe-line">{[labels.stayType(accom.type), formatCity(accom.city), `★ ${accom.googleStars}`].join(' · ')}</p>
          </div>
          <Button variant="outline" size="sm" icon="share" onClick={share}>{copied ? t('m.events.linkCopied') : t('m.events.share')}</Button>
        </div>

        <div className={`xe-mosaic n${tiles.length === 2 ? 2 : tiles.length}`}>
          <span className="xe-ph big">{photos[0] && <Img src={photos[0]} alt={accom.name} width={1200} height={900} sizes="60vw" priority />}</span>
          {tiles.map(src => <span key={src} className="xe-ph"><Img src={src} alt="" width={600} height={460} sizes="30vw" /></span>)}
        </div>

        <div className="xe-cols">
          <div className="xe-main">
            {accom.description && <p className="xs-desc">{accom.description}</p>}
            {(accom.amenities.length > 0 || accom.maxGuests) && (
              <section>
                <h2 className="xe-h2">What’s here</h2>
                <ul className="xs-here">
                  {accom.amenities.map(a => <li key={a}><Icon name="check" size={16} /> {a}</li>)}
                  {accom.maxGuests ? <li><Icon name="users" size={16} /> {t('m.book.maxParty', { n: accom.maxGuests })}</li> : null}
                </ul>
              </section>
            )}
            {accom.roomViews.length > 0 && (
              <section>
                <h2 className="xe-h2">{t('m.stay.roomView')}</h2>
                <div className="xs-grid">
                  {accom.roomViews.map((v, i) => <span key={i} className="xs-room"><Img src={v} alt={`${t('m.stay.roomView')} ${i + 1}`} width={600} height={420} sizes="260px" /></span>)}
                </div>
              </section>
            )}
            {near.length > 0 && (
              <section>
                <h2 className="xe-h2">Around {accom.name}</h2>
                <div className="xs-grid">
                  {near.map(v => (
                    <Link key={v.id} href={`/vendor/${v.id}`} className="wh-place">
                      <span className="wh-place-img">
                        {v.images?.[0] && <Img src={v.images[0]} alt="" width={600} height={420} sizes="260px" />}
                        {v.isPremium && <span className="wh-badge">★ B.O.N</span>}
                        <span className="mkw-min">{Math.max(1, Math.round(v.km * 12))} min</span>
                        <SaveHeart kind="vendors" id={v.id} className="save-btn xw-heart" size={16} />
                      </span>
                      <span className="wh-place-t"><b>{v.name}</b><small>{[labels.category(v.category), v.neighborhood].filter(Boolean).join(' · ')}</small></span>
                    </Link>
                  ))}
                </div>
              </section>
            )}
          </div>

          <aside className="xe-side">
            <Card pad className="xe-book">
              {accom.partner && <span><StatusTag tone="bad" icon="star">ETA Partner</StatusTag></span>}
              <h2 className="xs-bh">{t('m.stay.bookDirectTitle')}</h2>
              <p className="ui-small" style={{ margin: 0 }}>
                {accom.nightlyPrice != null ? <><Price usd={accom.nightlyPrice} style={{ fontWeight: 700, color: 'var(--rum-text)' }} /> {t('m.stay.perNightGuide')} · </> : null}
                {t('m.stay.noFees')}
              </p>
              {primary && <a className="ui-btn main lg xe-wide" {...open(primary)}><Icon name={primary.icon} size={16} /> {primary.label}</a>}
              {others.length > 0 && <div className="xe-acts">{others.map(c => <a key={c.key} className="ui-btn quiet sm" {...open(c)}>{c.label}</a>)}</div>}
              {!contacts.length && <p className="ui-small">{t('m.stay.noContact')}</p>}
              {directions && <a className="ui-btn outline md xe-wide" href={directions} target="_blank" rel="noopener noreferrer"><Icon name="navigate" size={15} /> {t('m.nav.directions')}</a>}
            </Card>
          </aside>
        </div>
      </div>
    </main>
  )
}
