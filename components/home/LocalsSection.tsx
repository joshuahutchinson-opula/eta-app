// components/home/LocalsSection.tsx — Local Home's own section ("I live in
// Jamaica"): local perks (rewards with audience "local"), earning by bringing
// tourists (the referral code, shared), and what's on this weekend in town.
// Each part shows a clean empty line when there's nothing yet.
'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import Icon from '@/lib/icons'
import { SectionHead } from '@/components/home/bits'
import { DateTile } from '@/components/home/HomeEvents'
import { useRegion } from '@/components/RegionProvider'
import { useTabShow } from '@/components/TabKeeper'
import { apiJson } from '@/lib/api-client'
import { getCurrentUser } from '@/lib/auth-client'
import { useLang } from '@/lib/i18n-client'
import { absoluteUrl } from '@/lib/site-url'
import { triggerHaptic } from '@/lib/haptics'
import type { RewardItem } from '@/lib/rewards'

interface WeekendEvent { id: string; title: string; venueName: string; startAt: string }
interface Referral { code: string; pointsPerReferral: number; invited: number; rewarded: number; link?: string | null; shareText?: string | null }

export default function LocalsSection() {
  const { t, lang } = useLang()
  const { city, ready } = useRegion()
  const locale = lang === 'en' ? 'en-US' : lang
  const [perks, setPerks] = useState<RewardItem[] | null>(null)
  const [weekend, setWeekend] = useState<WeekendEvent[] | null>(null)
  const [referral, setReferral] = useState<Referral | null>(null)
  const [signedIn, setSignedIn] = useState(false)
  const [copied, setCopied] = useState(false)

  const load = useCallback(() => {
    const user = getCurrentUser()
    setSignedIn(Boolean(user))
    apiJson<Array<RewardItem & { audience?: string }>>(`/api/rewards?city=${city}`)
      .then(r => setPerks((Array.isArray(r) ? r : []).filter(x => x.audience === 'local').slice(0, 4)))
      .catch(() => setPerks([]))
    fetch(`/api/events?city=${city}&window=weekend&limit=6`)
      .then(r => (r.ok ? r.json() : []))
      .then(d => setWeekend(Array.isArray(d) ? d : []))
      .catch(() => setWeekend([]))
    if (user) apiJson<Referral>('/api/referrals').then(setReferral).catch(() => setReferral(null))
  }, [city])

  useEffect(() => { if (ready) load() }, [ready, load])
  useTabShow('/', () => { if (ready) load() })

  const share = async () => {
    if (!referral) return
    triggerHaptic('light')
    // Spec 2: the /r/ link, and the message leads with the friend's benefit.
    const url = referral.link || absoluteUrl(`/r/${encodeURIComponent(referral.code)}`)
    const text = referral.shareText ? referral.shareText.replace(` ${url}`, '') : t('m.invite.shareText', { code: referral.code, points: referral.pointsPerReferral })
    if (navigator.share) { navigator.share({ title: 'ETA', text, url }).catch(() => {}); return }
    await navigator.clipboard?.writeText(`${text} ${url}`).catch(() => {})
    setCopied(true)
    setTimeout(() => setCopied(false), 1800)
  }

  const when = (iso: string) => new Date(iso).toLocaleString(locale, { weekday: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'America/Jamaica' })
  const empty = (key: 'm.local.perksEmpty' | 'm.local.weekendEmpty') => <p style={{ padding: '0 20px', fontSize: '14px', color: 'var(--label-secondary)' }}>{t(key)}</p>

  return (
    <section className="home-section" aria-label={t('m.local.title')}>
      <SectionHead eyebrow={t('m.local.eyebrow')} title={t('m.local.title')} />

      {/* Local perks */}
      <h3 style={{ padding: '0 20px', fontSize: '17px', fontWeight: 700, color: 'var(--label-primary)' }}>{t('m.local.perks')}</h3>
      <p style={{ padding: '0 20px', fontSize: '13px', color: 'var(--label-secondary)', marginBottom: '8px' }}>{t('m.local.perksSub')}</p>
      {perks === null ? <div className="home-skel" style={{ height: '72px', margin: '0 20px' }} aria-hidden /> : perks.length === 0 ? empty('m.local.perksEmpty') : (
        <div className="horizontal-scroll" style={{ padding: '0 20px 6px', gap: '10px' }}>
          {perks.map(p => (
            <Link key={p.id} href="/rewards" className="home-card press" onClick={() => triggerHaptic('light')} style={{ flex: '0 0 220px', padding: '12px 14px', textDecoration: 'none', display: 'flex', gap: '10px', alignItems: 'center' }}>
              <Icon name={p.icon} size={22} style={{ color: 'var(--rum-text)', flexShrink: 0 }} />
              <span style={{ minWidth: 0 }}>
                <span style={{ display: 'block', fontSize: '15px', fontWeight: 700, color: 'var(--label-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.name}</span>
                <span className="num-font" style={{ display: 'block', fontSize: '13px', color: 'var(--label-secondary)' }}>{t('m.rewards.ptsShort', { n: p.cost.toLocaleString(locale) })}</span>
              </span>
            </Link>
          ))}
        </div>
      )}

      {/* Earn by bringing tourists */}
      <div className="home-card" style={{ margin: '16px 20px 0', padding: '14px 16px', display: 'flex', alignItems: 'center', gap: '12px' }}>
        <Icon name="users" size={24} style={{ color: 'var(--rum-text)', flexShrink: 0 }} />
        <span style={{ flex: 1, minWidth: 0 }}>
          <span style={{ display: 'block', fontSize: '16px', fontWeight: 700, color: 'var(--label-primary)' }}>{t('m.local.bring')}</span>
          <span style={{ display: 'block', fontSize: '13px', color: 'var(--label-secondary)' }}>{t('m.local.bringSub')}</span>
          {referral && <span className="num-font" style={{ display: 'block', fontSize: '13px', fontWeight: 700, color: 'var(--rum-text)', marginTop: '2px' }}>{referral.code}</span>}
        </span>
        {signedIn
          ? <button className="btn btn-secondary press" onClick={share} disabled={!referral} style={{ minHeight: '40px', padding: '0 14px', fontSize: '14px' }}>{copied ? t('m.events.linkCopied') : t('m.invite.share')}</button>
          : <Link href="/register?next=/" className="btn btn-secondary press" style={{ minHeight: '40px', padding: '0 14px', fontSize: '14px', textDecoration: 'none' }}>{t('m.signUp')}</Link>}
      </div>

      {/* What's on this weekend */}
      <h3 style={{ padding: '0 20px', margin: '20px 0 8px', fontSize: '17px', fontWeight: 700, color: 'var(--label-primary)' }}>{t('m.local.weekend')}</h3>
      {weekend === null ? <div className="home-skel" style={{ height: '64px', margin: '0 20px' }} aria-hidden /> : weekend.length === 0 ? empty('m.local.weekendEmpty') : (
        <div className="horizontal-scroll" style={{ padding: '0 20px 6px', gap: '12px' }}>
          {weekend.map(ev => (
            <Link key={ev.id} href={`/events/${ev.id}`} className="cd-event press" onClick={() => triggerHaptic('light')}>
              <DateTile iso={ev.startAt} small />
              <span style={{ flex: 1, minWidth: 0 }}>
                <span className="cd-event-title">{ev.title}</span>
                <span className="cd-event-sub">{ev.venueName} · {when(ev.startAt)}</span>
              </span>
            </Link>
          ))}
        </div>
      )}
    </section>
  )
}
