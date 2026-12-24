// components/tabs/ProfileTab.tsx — the traveler's profile (route /profile,
// kept alive by components/TabKeeper): Bookings, Saved, Rewards
// (points, vouchers, discoveries and wallet in one hub), Trips (app/trips),
// Notifications and Settings, with Safety always one tap away in the corner.
// The theme is Follow my phone (the default), Auto (dark at the selected
// town's real sunset), Light or Dark (lib/theme.ts).
// The screen is made of the section components in components/account (one
// set for both layouts); its state and actions come from useAccount().
// From 900 px it is the web Account page: a side menu and row-based sections.
'use client'

import Link from 'next/link'
import Dock from '@/components/Dock'
import Icon from '@/lib/icons'
import VerifyEmailBanner from '@/components/VerifyEmailBanner'
import { Button, Card, EmptyState, useWide } from '@/components/ui'
import { useAccount } from '@/components/account/useAccount'
import {
  AccountMenu, BusinessBanner, DeleteAccountSheet, EditProfileSheet, EmergencyContact, InviteCard, LangCurrency, LegalLinks,
  LowDataSetting, NotifySettings, PointsWallet, ProfileCard, SecuritySection, ThemeSetting, TripLink, WebSection, WhatsappSetting, YourData
} from '@/components/account/sections'

const WEB_NAV = [
  ['profile', 'Profile'], ['security', 'Sign-in and security'], ['notifications', 'Notifications'], ['language', 'Language and currency'],
  ['look', 'Look'], ['safety', 'Safety contact'], ['privacy', 'Privacy and data'], ['crew', 'Bring your crew'], ['business', 'ETA Business']
] as const

export default function ProfilePage() {
  const a = useAccount()
  const { mounted, user, t, showSettingsSheet, setShowSettingsSheet, loggingOut, handleLogout } = a
  const wide = useWide()

  if (!mounted) {
    return (
      <main style={{ minHeight: '100dvh', background: 'var(--system-bg)', paddingBottom: '80px' }}>
        <Dock />
      </main>
    )
  }

  if (wide) {
    if (!user) {
      return (
        <main className="xe">
          <div className="gw-page">
            <h1 className="xe-h1">Account</h1>
            <EmptyState icon="user" title={t('m.profile.loginTitle')} text={t('m.profile.loginBody')} action={<div className="ui-hstack"><Button href="/register?next=/profile">{t('m.signUp')}</Button><Button variant="outline" href="/login?next=/profile">{t('m.logIn')}</Button></div>} />
            <WebSection id="language" title={t('m.guest.settings')}><LangCurrency a={a} web /></WebSection>
          </div>
        </main>
      )
    }
    return (
      <main className="xe wsheet">
        <div className="gw-page">
          <h1 className="xe-h1">Account</h1>
          <div className="ac-grid">
            <nav className="ui-card ac-nav" aria-label="Account sections">
              {WEB_NAV.map(([id, label]) => <a key={id} href={`#${id}`}>{label}</a>)}
              <button className="ac-out" onClick={handleLogout} disabled={loggingOut}>{loggingOut ? t('m.profile.logoutBusy') : t('m.profile.logout')}</button>
            </nav>
            <div className="ac-main">
              <span id="profile" className="ac-anchor" />
              <VerifyEmailBanner padded={false} />
              <ProfileCard a={a} web />
              <SecuritySection a={a} />
              <WebSection id="notifications" title="Notifications">
                <NotifySettings a={a} web />
                <WhatsappSetting a={a} web />
              </WebSection>
              <WebSection id="language" title="Language, currency and look">
                <LangCurrency a={a} web />
                <span id="look" className="ac-anchor" />
                <ThemeSetting a={a} web />
                <LowDataSetting a={a} web />
              </WebSection>
              <EmergencyContact a={a} web />
              <YourData a={a} web />
              <InviteCard a={a} web />
              <BusinessBanner a={a} />
              <Card pad className="ac-links">
                <Link href="/bookings">{t('m.profile.bookings')}</Link>
                <Link href="/trips">{t('m.trips.title')}</Link>
                <Link href="/saved">{t('m.profile.saved')}</Link>
                <Link href="/rewards">{t('m.profile.rewards')}</Link>
                <Link href="/notifications">{t('m.profile.notifications')}</Link>
                <Link href="/safety"><Icon name="shield" size={14} /> {t('m.profile.safety')}</Link>
              </Card>
              <LegalLinks a={a} web />
            </div>
          </div>
        </div>
        <DeleteAccountSheet a={a} />
        <EditProfileSheet a={a} />
      </main>
    )
  }

  if (!user) {
    return (
      <main style={{ minHeight: '100dvh', background: 'var(--system-bg)', paddingBottom: '80px' }}>
        <div className="empty-state" style={{ minHeight: '50vh' }}>
          <Icon name="user" size={32} style={{ color: 'var(--label-tertiary)' }} />
          <p style={{ fontSize: '17px', fontWeight: 600, color: 'var(--label-primary)' }}>{t('m.profile.loginTitle')}</p>
          <p style={{ fontSize: '15px', color: 'var(--label-secondary)' }}>
            {t('m.profile.loginBody')}
          </p>
          <div style={{ display: 'flex', gap: '10px', marginTop: '8px', width: '100%', maxWidth: '360px' }}>
            <Link href="/register?next=/profile" className="btn btn-primary" style={{ flex: 1, textDecoration: 'none' }}>{t('m.signUp')}</Link>
            <Link href="/login?next=/profile" className="btn btn-secondary" style={{ flex: 1, textDecoration: 'none' }}>{t('m.logIn')}</Link>
          </div>
        </div>
        <section aria-label={t('m.guest.settings')} style={{ padding: '0 16px' }}>
          <h2 style={{ fontSize: '20px', fontWeight: 800, color: 'var(--label-primary)', margin: '0 0 12px' }}>{t('m.guest.settings')}</h2>
          <LangCurrency a={a} />
        </section>
        <Dock />
      </main>
    )
  }

  return (
    <main style={{ minHeight: '100dvh', background: 'var(--system-bg)', paddingBottom: '80px' }}>
      {/* Safety: always visible, whatever you scroll to */}
      <Link
        href="/safety"
        aria-label={t('m.safety.title')}
        style={{ position: 'fixed', top: 'calc(env(safe-area-inset-top, 0px) + 12px)', right: '16px', zIndex: 30, display: 'inline-flex', alignItems: 'center', gap: '6px', minHeight: '40px', padding: '0 14px', borderRadius: '999px', background: 'var(--error)', color: 'white', fontSize: '14px', fontWeight: 700, textDecoration: 'none', boxShadow: 'var(--shadow-elevated)' }}
      >
        <Icon name="shield" size={16} /> {t('m.profile.safety')}
      </Link>
      <div style={{ padding: '64px 16px 16px' }}>
        <div style={{ marginBottom: '16px' }}><VerifyEmailBanner padded={false} /></div>
        <ProfileCard a={a} />

        <PointsWallet a={a} />

        <InviteCard a={a} />

        <AccountMenu a={a} />

        <button className="btn btn-secondary" style={{ width: '100%', marginTop: '16px' }} onClick={handleLogout} disabled={loggingOut}>
          {loggingOut ? t('m.profile.logoutBusy') : t('m.profile.logout')}
        </button>
      </div>

      {/* Settings Sheet */}
      <div className={`bottom-sheet-overlay ${showSettingsSheet ? 'open' : ''}`} onClick={() => setShowSettingsSheet(false)} />
      <div className={`bottom-sheet ${showSettingsSheet ? 'open' : ''}`} role="dialog" aria-modal="true" aria-label={t('m.profile.settings')} style={{ maxHeight: '88vh', overflowY: 'auto' }}>
        <div className="sheet-grabber" />
        <div style={{ padding: '0 20px 20px' }}>
          <h3 style={{ fontSize: '20px', fontWeight: 700, color: 'var(--label-primary)', marginBottom: '16px' }}>{t('m.profile.settings')}</h3>

          <LangCurrency a={a} />

          <TripLink a={a} />

          <WhatsappSetting a={a} />

          <ThemeSetting a={a} />

          <NotifySettings a={a} />

          <LowDataSetting a={a} />

          <EmergencyContact a={a} />

          <YourData a={a} />

          <LegalLinks a={a} />

          <button className="btn btn-tertiary" style={{ width: '100%' }} onClick={() => setShowSettingsSheet(false)}>
            {t('m.profile.done')}
          </button>
        </div>
      </div>

      <DeleteAccountSheet a={a} />

      {/* Edit profile */}
      <EditProfileSheet a={a} />

      <Dock />
    </main>
  )
}
