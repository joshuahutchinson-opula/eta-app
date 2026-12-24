// app/rewards/page.tsx — the Rewards hub (Profile → Rewards, or the points
// pill on Home), after docs/mockups/RewardsHub.dc.html. Top to bottom:
//   top bar         back, "Rewards", and "?" (Tiers & Earning)
//   status card     tier chip, member since, points to spend, progress to
//                   the next tier, lifetime points, "Your status never drops"
//   quick buttons   Scan To Earn (Scan & Pay), My Rewards, History
//   Boosts          today in the town: quiet hours (live bar + countdown),
//                   rainy-day bonus, crew bonus
//   Rewards         filter pills: All, Vendor Perks, Insider Only, Events, ETA Perks
//   Give Back       the town's cause, community progress, give right there
//   Badges          collected n of N, medals and rings, "one more to unlock"
//   Leaderboard     this month in the town, your row, opt-in switch
//   Tiers & How To Earn link, and "Points can't be exchanged for cash."
'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import Dock from '@/components/Dock'
import Icon from '@/lib/icons'
import ErrorState from '@/components/ErrorState'
import RewardsTop from '@/components/rewards/RewardsTop'
import StatusCard, { type HubStatus } from '@/components/rewards/StatusCard'
import Boosts, { type BoostView } from '@/components/rewards/Boosts'
import RewardsCatalog from '@/components/rewards/RewardsCatalog'
import GiveBack, { type CauseView } from '@/components/rewards/GiveBack'
import Badges, { type BadgeView } from '@/components/rewards/Badges'
import Leaderboard, { type Board } from '@/components/rewards/Leaderboard'
import { apiJson } from '@/lib/api-client'
import { USER_EVENT, getCurrentUser, type CurrentUser } from '@/lib/auth-client'
import { refreshMe } from '@/lib/rewards-client'
import { useLang } from '@/lib/i18n-client'
import { useRegion } from '@/components/RegionProvider'
import { useLabels } from '@/lib/labels'
import { triggerHaptic } from '@/lib/haptics'
import { REWARD_TIERS } from '@/lib/rewardTiers'
import type { RewardItem } from '@/lib/rewards'
import { Button, Card, ErrorBox, Skeleton, SignedOutCard, useMe, useWide } from '@/components/ui'
import { absoluteUrl } from '@/lib/site-url'
import { authHeaders } from '@/lib/api-client'

interface Hub {
  city: string
  status: (HubStatus & { leaderboardOptIn: boolean; birthday: string | null; local: boolean }) | null
  boosts: BoostView[]
  cause: CauseView | null
  badges: BadgeView[]
  leaderboard: Board
  activeVouchers: number
  indoorSpots?: number
  /** Bring Your Crew: the friend's progress until they qualify (Spec 2). */
  crewProgress?: { text: string; spentCents: number; qualifyCents: number } | null
}

export default function RewardsHub() {
  const { t, lang } = useLang()
  const labels = useLabels()
  const { city, town, ready } = useRegion()
  const [mounted, setMounted] = useState(false)
  const [user, setUser] = useState<CurrentUser | null>(null)
  const [hub, setHub] = useState<Hub | null>(null)
  const [failed, setFailed] = useState(false)
  const [catalog, setCatalog] = useState<RewardItem[] | null>(null)
  const wide = useWide()
  const { me: who, ready: whoReady } = useMe()
  const [referral, setReferral] = useState<{ code: string; link: string; friendBonus: number; inviterBonus: number; invited: number; rewarded: number; pointsEarned: number; invitesLeftThisYear: number } | null>(null)
  const [copied, setCopied] = useState(false)

  const load = useCallback(async () => {
    setFailed(false)
    try {
      const [h, c] = await Promise.all([
        apiJson<Hub>(`/api/rewards/hub?city=${city}`),
        apiJson<RewardItem[]>(`/api/rewards?city=${city}`).catch(() => [] as RewardItem[])
      ])
      setHub(h)
      setCatalog(Array.isArray(c) ? c : [])
    } catch {
      setFailed(true)
    }
  }, [city])

  useEffect(() => {
    setUser(getCurrentUser())
    setMounted(true)
    refreshMe().then(u => { if (u) setUser(u) })
    const read = () => setUser(getCurrentUser())
    window.addEventListener(USER_EVENT, read)
    return () => window.removeEventListener(USER_EVENT, read)
  }, [])

  useEffect(() => {
    if (!wide || !user) return
    fetch('/api/referrals', { headers: authHeaders() }).then(r => (r.ok ? r.json() : null)).then(d => d && setReferral(d)).catch(() => {})
  }, [wide, user])

  useEffect(() => {
    if (!ready || !mounted) return
    setCatalog(null)
    load()
  }, [ready, mounted, load])

  if (!mounted) return <main className="rw"><Dock /></main>

  if (wide) {
    if (whoReady && !who) return <main className="xe"><div className="gw-page"><h1 className="xe-h1">Rewards</h1><SignedOutCard icon="star" title="Log in to see your points" /></div></main>
    const status: HubStatus | null = user && hub?.status ? { ...hub.status, points: user.points, lifetimePoints: user.lifetimePoints ?? hub.status.lifetimePoints } : null
    const month = new Date().toLocaleDateString(lang === 'en' ? 'en-US' : lang, { month: 'long', timeZone: 'America/Jamaica' })
    const life = status?.lifetimePoints ?? 0
    const top = REWARD_TIERS[REWARD_TIERS.length - 1].threshold
    const since = user?.createdAt ? new Date(user.createdAt).toLocaleDateString('en-US', { month: 'short', year: 'numeric' }) : null
    const link = referral ? referral.link || absoluteUrl(`/r/${encodeURIComponent(referral.code)}`) : null
    const copy = async () => { if (!link) return; await navigator.clipboard?.writeText(link).catch(() => {}); setCopied(true); setTimeout(() => setCopied(false), 1500) }
    return (
      <main className="xe rw-web">
        <div className="gw-page">
          <h1 className="xe-h1">{t('m.rw.title')}</h1>
          {failed && !hub ? <ErrorBox onRetry={load} /> : (
            <>
              <section className="rw-hero" aria-label="Your points">
                <div className="rw-hero-l">
                  {user ? (
                    <>
                      <p className="rw-chiprow"><span className="rw-tier">{labels.tier(status?.tier ?? 'VISITOR')}</span>{since && <span>Member since {since}</span>}</p>
                      <p className="rw-pts"><span className="num">{(user.points ?? 0).toLocaleString('en-US')}</span><small>points</small></p>
                      <p className="rw-next">{status?.next ? `${status.pointsToNext.toLocaleString('en-US')} more to ${labels.tier(status.next)}` : 'Top tier. Your status never drops.'} · {life.toLocaleString('en-US')} lifetime</p>
                      <div className="rw-bar"><i style={{ width: `${Math.min(100, (life / top) * 100)}%` }} /></div>
                      <div className="rw-ticks">
                        {REWARD_TIERS.map(x => <span key={x.key} className={x.key === status?.tier ? 'on' : ''}>{labels.tier(x.key)}{x.threshold ? ` · ${x.threshold.toLocaleString('en-US')}` : ''}</span>)}
                      </div>
                    </>
                  ) : (
                    <>
                      <p className="rw-pts" style={{ fontSize: 44 }}>{t('m.rw.guestEarn')}</p>
                      <p className="rw-next">{t('m.rewards.loginBody')}</p>
                      <div className="ui-hstack"><Button href="/register?next=/rewards" variant="gold">{t('m.signUp')}</Button><Button href="/login?next=/rewards" variant="outline">{t('m.logIn')}</Button></div>
                    </>
                  )}
                </div>
                <nav className="rw-nav" aria-label="Rewards pages">
                  <Link href="/rewards/tiers"><b>Tiers and earning</b><Icon name="chevronRight" size={16} /></Link>
                  {user && <Link href="/rewards/mine"><b>My rewards</b>{hub?.activeVouchers ? <em>{hub.activeVouchers} active</em> : <Icon name="chevronRight" size={16} />}</Link>}
                  {user && <Link href="/rewards/passport"><b>Passport</b><Icon name="chevronRight" size={16} /></Link>}
                  {user && <Link href="/rewards/history"><b>Points history</b><Icon name="chevronRight" size={16} /></Link>}
                </nav>
              </section>

              {hub?.crewProgress && (
                <Card pad>
                  <b>{hub.crewProgress.text}</b>
                  <div className="rw-bar light"><i style={{ width: `${Math.min(100, Math.round((hub.crewProgress.spentCents / hub.crewProgress.qualifyCents) * 100))}%` }} /></div>
                </Card>
              )}

              {user && (
                <section className="rw-boosts" aria-label={t('m.rw.boostsTitle')}>
                  <h2 className="xe-h2">{t('m.rw.boostsTitle')}</h2>
                  {hub ? <Boosts boosts={hub.boosts} indoorSpots={hub.indoorSpots ?? 0} /> : <Skeleton h={76} r={16} />}
                </section>
              )}

              <div className="rw-two">
                {user && (
                  <Card pad className="rw-badges">
                    {hub ? <Badges badges={hub.badges} /> : <Skeleton h={160} />}
                  </Card>
                )}
                {hub?.cause && <GiveBack cause={hub.cause} townName={town.name} points={user?.points ?? 0} signedIn={Boolean(user)} onDonated={cause => { setHub(h => h ? { ...h, cause } : h); load() }} />}
              </div>

              <section className="rw-cat" aria-label={t('m.rw.rewards')}>
                <h2 className="xe-h2">Spend your points</h2>
                {failed && catalog === null ? <ErrorBox onRetry={load} /> : <RewardsCatalog rewards={catalog} points={user?.points ?? 0} lifetimePoints={status?.lifetimePoints ?? 0} signedIn={Boolean(user)} onRedeemed={load} />}
              </section>

              {user && (
                <div className="rw-two">
                  <Card pad className="rw-board">
                    <h2 className="xe-h2" style={{ margin: 0 }}>This month in {town.name}</h2>
                    <p className="ui-small">{month} · the most active ETA members</p>
                    {hub ? <Leaderboard board={hub.leaderboard} optedIn={hub.status?.leaderboardOptIn ?? false} townName={town.name} signedIn onChange={load} /> : <Skeleton h={200} />}
                  </Card>
                  <Card pad className="rw-crew">
                    <h2 className="xe-h2" style={{ margin: 0 }}>Bring your crew</h2>
                    {referral ? (
                      <>
                        <p className="xe-line">When a friend joins with your link and makes their first payment, they get {referral.friendBonus} points and you get {referral.inviterBonus}.</p>
                        <div className="rw-link"><span>{link?.replace(/^https?:\/\//, '')}</span><Button size="sm" onClick={copy}>{copied ? 'Copied' : 'Copy'}</Button></div>
                        <p className="ui-small">{referral.invited} invited · {referral.rewarded} rewarded · +{referral.pointsEarned} pts · {referral.invitesLeftThisYear} left this year</p>
                      </>
                    ) : <Skeleton h={90} />}
                  </Card>
                </div>
              )}
              <p className="ui-small wl-c">{t('m.rw.footer')}</p>
            </>
          )}
        </div>
      </main>
    )
  }


  // Guests see the hub too — tiers, rewards and Give Back — with "Sign up to start earning".
  if (!user) {
    return (
      <main className="rw">
        <RewardsTop title={t('m.rw.title')} fallback="/profile" />
        <div className="rh-pad content-fade-in">
          <section className="rh-card" style={{ padding: '20px', textAlign: 'center' }} aria-label={t('m.rw.guestEarn')}>
            <Icon name="gift" size={30} style={{ color: 'var(--rum-text)' }} />
            <h2 style={{ fontSize: '20px', fontWeight: 800, margin: '8px 0 4px', color: 'var(--label-primary)' }}>{t('m.rw.guestEarn')}</h2>
            <p className="rh-sub" style={{ fontSize: '14px', marginBottom: '14px' }}>{t('m.rewards.loginBody')}</p>
            <div style={{ display: 'flex', gap: '10px' }}>
              <Link href="/register?next=/rewards" className="btn btn-primary press" style={{ flex: 1, textDecoration: 'none' }} onClick={() => triggerHaptic('light')}>{t('m.signUp')}</Link>
              <Link href="/login?next=/rewards" className="btn btn-secondary press" style={{ flex: 1, textDecoration: 'none' }}>{t('m.logIn')}</Link>
            </div>
          </section>

          <Link href="/rewards/tiers" className="rh-card rh-link press" style={{ marginTop: '16px' }} onClick={() => triggerHaptic('light')}>
            <span className="rh-ic" aria-hidden>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 20h4V10H4zM10 20h4V4h-4zM16 20h4v-7h-4z" /></svg>
            </span>
            <span style={{ flex: 1, minWidth: 0 }}>
              <span style={{ display: 'block', fontSize: '15px', fontWeight: 700 }}>{t('m.rw.tiersLink')}</span>
              <span className="rh-sub" style={{ display: 'block', fontSize: '13px' }}>{REWARD_TIERS.map(x => labels.tier(x.key)).join(' → ')}</span>
            </span>
            <Icon name="chevronRight" size={14} style={{ color: 'var(--rum-text)' }} />
          </Link>

          <section className="rh-sec" aria-label={t('m.rw.rewards')}>
            <p className="rh-eb">{t('m.rw.spendEyebrow')}</p>
            <h2 className="rh-st" style={{ marginBottom: '12px' }}>{t('m.rw.rewards')}</h2>
            {failed && catalog === null ? <ErrorState compact onRetry={load} /> : <RewardsCatalog rewards={catalog} points={0} lifetimePoints={0} signedIn={false} onRedeemed={load} />}
          </section>

          {hub?.cause && <GiveBack cause={hub.cause} townName={town.name} points={0} signedIn={false} onDonated={() => load()} />}
          <p className="rh-sub" style={{ margin: '20px 4px 0', fontSize: '12px', textAlign: 'center' }}>{t('m.rw.footer')}</p>
        </div>
        <Dock />
      </main>
    )
  }

  // Live balances from the cached user (they move as you redeem or donate); the rest from the hub.
  const status: HubStatus | null = hub?.status ? { ...hub.status, points: user.points, lifetimePoints: user.lifetimePoints ?? hub.status.lifetimePoints } : null
  const month = new Date().toLocaleDateString(lang === 'en' ? 'en-US' : lang, { month: 'long', timeZone: 'America/Jamaica' })
  const help = (
    <Link href="/rewards/tiers" className="rh-round press" aria-label={t('m.rw.howItWorks')} onClick={() => triggerHaptic('light')}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><circle cx="12" cy="12" r="9" /><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14" /><circle cx="12" cy="17.2" r="0.6" fill="currentColor" /></svg>
    </Link>
  )

  return (
    <main className="rw">
      <RewardsTop title={t('m.rw.title')} fallback="/profile" right={help} />
      {failed && !hub ? <div className="rh-pad"><ErrorState onRetry={load} /></div> : !hub || !status ? (
        <div className="rh-pad" aria-hidden>
          <div className="skeleton-card" style={{ height: '210px', borderRadius: '22px' }}><div className="skeleton-image" style={{ height: '100%' }} /></div>
          <div className="skeleton-card" style={{ height: '64px', marginTop: '12px', borderRadius: '14px' }}><div className="skeleton-image" style={{ height: '100%' }} /></div>
        </div>
      ) : (
        <div className="rh-pad content-fade-in">
          <StatusCard status={status} activeVouchers={hub.activeVouchers} memberSince={user.createdAt ?? null} />

          {hub.crewProgress && (
            <div className="card" role="status" style={{ padding: '14px 16px', marginTop: '12px', cursor: 'default' }}>
              <p style={{ fontSize: '15px', fontWeight: 600, color: 'var(--label-primary)' }}>{hub.crewProgress.text}</p>
              <div className="rh-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, Math.round((hub.crewProgress.spentCents / hub.crewProgress.qualifyCents) * 100))} style={{ marginTop: '10px' }}>
                <i style={{ width: `${Math.min(100, Math.round((hub.crewProgress.spentCents / hub.crewProgress.qualifyCents) * 100))}%` }} />
              </div>
            </div>
          )}

          <section className="rh-sec" aria-label={t('m.rw.boostsTitle')}>
            <p className="rh-eb">{t('m.rw.todayIn', { town: town.name })}</p>
            <h2 className="rh-st" style={{ marginBottom: '12px' }}>{t('m.rw.boostsTitle')}</h2>
            <Boosts boosts={hub.boosts} indoorSpots={hub.indoorSpots ?? 0} />
          </section>

          <section className="rh-sec" aria-label={t('m.rw.rewards')}>
            <p className="rh-eb">{t('m.rw.spendEyebrow')}</p>
            <h2 className="rh-st" style={{ marginBottom: '12px' }}>{t('m.rw.rewards')}</h2>
            <RewardsCatalog rewards={catalog} points={user.points} lifetimePoints={status.lifetimePoints} signedIn onRedeemed={load} />
          </section>

          {hub.cause && (
            <GiveBack cause={hub.cause} townName={town.name} points={user.points} signedIn onDonated={cause => { setHub(h => h ? { ...h, cause } : h); load() }} />
          )}

          <section className="rh-sec" aria-label={t('m.rw.badges')}>
            <Badges badges={hub.badges} />
          </section>

          <section className="rh-sec" aria-label={t('m.rw.board')}>
            <p className="rh-eb">{town.name} · {month}</p>
            <h2 className="rh-st" style={{ marginBottom: '12px' }}>{t('m.rw.board')}</h2>
            <Leaderboard board={hub.leaderboard} optedIn={hub.status?.leaderboardOptIn ?? false} townName={town.name} signedIn onChange={load} />
          </section>

          <Link href="/rewards/tiers" className="rh-card rh-link press" style={{ marginTop: '24px' }} onClick={() => triggerHaptic('light')}>
            <span className="rh-ic" aria-hidden>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 20h4V10H4zM10 20h4V4h-4zM16 20h4v-7h-4z" /></svg>
            </span>
            <span style={{ flex: 1, minWidth: 0 }}>
              <span style={{ display: 'block', fontSize: '15px', fontWeight: 700 }}>{t('m.rw.tiersLink')}</span>
              <span className="rh-sub" style={{ display: 'block', fontSize: '13px' }}>{REWARD_TIERS.map(x => labels.tier(x.key)).join(' → ')}</span>
            </span>
            <Icon name="chevronRight" size={14} style={{ color: 'var(--rum-text)' }} />
          </Link>
          <p className="rh-sub" style={{ margin: '12px 4px 0', fontSize: '12px', textAlign: 'center' }}>{t('m.rw.footer')}</p>
        </div>
      )}
      <Dock />
    </main>
  )
}
