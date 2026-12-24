// components/account/sections.tsx — the account screen in small sections.
// Each one renders the phone Profile tab's card as it always has, or, with
// web, a row-based section for the web Account page (900 px and up). Both
// layouts get their state and actions from useAccount().
'use client'

import Link from 'next/link'
import Icon from '@/lib/icons'
import Price from '@/components/Price'
import { getTierForPoints } from '@/lib/rewardTiers'
import { pushSupported } from '@/lib/alerts-client'
import { LANGS, LANG_NAMES } from '@/lib/i18n'
import { Avatar, Button, Card, Field, ListRow, Segmented, Select, StatusTag, ToggleRow } from '@/components/ui'
import { NOTIFY_FIELD, NOTIFY_TYPES, type Account } from './useAccount'

export const fieldStyle: React.CSSProperties = { width: '100%', padding: '12px', borderRadius: '12px', border: '1px solid var(--separator)', background: 'var(--system-bg)', color: 'var(--label-primary)', fontSize: '16px', fontFamily: 'inherit', marginBottom: '8px' }

export function Switch({ on }: { on: boolean }) {
  return (
    <span aria-hidden style={{ width: '48px', height: '28px', borderRadius: '999px', background: on ? 'var(--rum)' : 'var(--separator)', position: 'relative', flexShrink: 0, transition: 'background 0.2s ease' }}>
      <span style={{ width: '22px', height: '22px', borderRadius: '50%', background: 'white', position: 'absolute', top: '3px', left: on ? '23px' : '3px', transition: 'left 0.2s ease' }} />
    </span>
  )
}

/** A web section: a card with a title and rows. */
function WebSection({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <Card pad className="ac-sec">
      <h2 id={id} className="ac-h">{title}</h2>
      {children}
    </Card>
  )
}

/** The name, photo, tier and "Edit profile". */
export function ProfileCard({ a, web }: { a: Account; web?: boolean }) {
  const { user, photoBusy, photoError, lang, t, labels, handleProfilePicUpload, openEdit } = a
  const memberSince = user && user.createdAt && !isNaN(Date.parse(user.createdAt))
    ? t('m.profile.memberSince', { date: new Date(user.createdAt).toLocaleDateString(lang === 'en' ? 'en-US' : lang, { month: 'long', year: 'numeric' }) })
    : null
  if (!user) return null
  if (web) return (
    <Card pad className="ac-head">
      <button className="ac-photo" onClick={handleProfilePicUpload} disabled={photoBusy} aria-label={t('m.profile.changePhoto')}>
        <Avatar name={user.name} src={user.avatarUrl ?? undefined} size={72} />
      </button>
      <span className="tp-t">
        <b className="ac-name">{user.name}</b>
        <small>{[user.homeCountry && t('m.profile.from', { place: user.homeCountry }), labels.tier(getTierForPoints(user.lifetimePoints ?? user.points).key), user.email].filter(Boolean).join(' · ')}</small>
        {memberSince && <small>{memberSince}</small>}
        {photoError && <small role="alert" style={{ color: 'var(--bad-ink)' }}>{photoError}</small>}
      </span>
      <Button size="sm" variant="outline" onClick={handleProfilePicUpload} loading={photoBusy}>{t('m.profile.changePhoto')}</Button>
      <Button size="sm" variant="outline" onClick={openEdit}>{t('m.profile.edit')}</Button>
    </Card>
  )
  return (
    <>
        <div className="card" style={{ padding: '24px', textAlign: 'center', marginBottom: '24px' }}>
          <button
            onClick={handleProfilePicUpload}
            disabled={photoBusy}
            aria-label={t('m.profile.changePhoto')}
            className="tappable"
            style={{
              border: 'none',
              padding: 0,
              width: '72px',
              height: '72px',
              borderRadius: '50%',
              background: 'var(--system-bg-secondary)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              margin: '0 auto 12px',
              overflow: 'hidden',
              cursor: 'pointer'
            }}
          >
            {user.avatarUrl ? (
              <img src={user.avatarUrl} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', opacity: photoBusy ? 0.5 : 1 }} />
            ) : (
              <Icon name={photoBusy ? 'clock' : 'user'} size={32} style={{ color: 'var(--label-secondary)' }} />
            )}
          </button>
          <p style={{ fontSize: '11px', color: 'var(--label-secondary)', marginBottom: '4px' }}>{photoBusy ? t('m.stories.posting') : t('m.profile.tapPhoto')}</p>
          {photoError && <p role="alert" style={{ fontSize: '12px', color: 'var(--error)', marginBottom: '4px' }}>{photoError}</p>}
          <h2 style={{ fontSize: '22px', fontWeight: 700, color: 'var(--label-primary)' }}>{user.name}</h2>
          <p style={{ fontSize: '15px', color: 'var(--label-secondary)', marginTop: '2px' }}>{user.email}</p>
          {(user.bio || user.homeCountry) && (
            <p style={{ fontSize: '14px', color: 'var(--label-primary)', marginTop: '6px', lineHeight: 1.4 }}>
              {user.bio}{user.bio && user.homeCountry ? ' · ' : ''}{user.homeCountry ? t('m.profile.from', { place: user.homeCountry }) : ''}
            </p>
          )}
          <button className="btn btn-tertiary" onClick={openEdit} style={{ margin: '4px auto 0', minHeight: '36px', fontSize: '15px' }}>
            <Icon name="settings" size={14} /> {t('m.profile.edit')}
          </button>
          {memberSince && (
            <p style={{ fontSize: '13px', color: 'var(--label-secondary)', marginTop: '4px' }}>{memberSince}</p>
          )}
          <span className="chip" style={{ cursor: 'default', marginTop: '10px' }}>
            <Icon name={getTierForPoints(user.lifetimePoints ?? user.points).icon as any} size={14} style={{ color: 'var(--rum-text)' }} />
            {labels.tier(getTierForPoints(user.lifetimePoints ?? user.points).key)}
          </span>
        </div>
    </>
  )
}

/** Points and wallet balance (phone). */
export function PointsWallet({ a, web }: { a: Account; web?: boolean }) {
  const { user, t } = a
  if (!user) return null
  void web
  return (
    <>
        <div className="grid-2" style={{ gap: '12px', marginBottom: '24px' }}>
          <Link href="/rewards" className="card" style={{ padding: '16px', textAlign: 'center', textDecoration: 'none' }}>
            <p className="num-font" style={{ fontSize: '22px', fontWeight: 700, color: 'var(--rum)' }}>{user.points.toLocaleString()}</p>
            <p style={{ fontSize: '11px', fontWeight: 600, color: 'var(--label-secondary)', textTransform: 'uppercase', letterSpacing: '1px', marginTop: '4px' }}>{t('m.profile.points')}</p>
          </Link>
          <Link href="/pay" className="card" style={{ padding: '16px', textAlign: 'center', textDecoration: 'none' }}>
            <Price usd={user.walletBalance} style={{ fontSize: '22px', fontWeight: 700, color: 'var(--label-primary)' }} />
            <p style={{ fontSize: '11px', fontWeight: 600, color: 'var(--label-secondary)', textTransform: 'uppercase', letterSpacing: '1px', marginTop: '4px' }}>{t('m.profile.wallet')}</p>
          </Link>
        </div>
    </>
  )
}

/** Bring your crew: your code, share, and adding a friend's code. */
export function InviteCard({ a, web }: { a: Account; web?: boolean }) {
  const { t, referral, crewCode, setCrewCode, crewCodeMsg, inviteCopied, shareInvite, addCrewCode } = a
  if (web) return (
    referral ? (
      <WebSection id="crew" title="Bring your crew">
        <p className="ui-small" style={{ fontSize: 15 }}>{t('m.invite.body', { points: referral.pointsPerReferral })}</p>
        <div className="rw-link"><span>{t('m.invite.code')}: {referral.code}</span><Button size="sm" icon="share" onClick={shareInvite}>{inviteCopied ? 'Copied' : t('m.invite.share')}</Button></div>
        {referral.invited > 0 && <p className="ui-small">{t('m.invite.stats', { invited: referral.invited, rewarded: referral.rewarded, earned: referral.pointsEarned })} · {referral.invitesLeftThisYear} invites left this year</p>}
        {referral.friends?.length > 0 && referral.friends.map(f => <ListRow key={f.id} title={f.name} sub={f.progress} />)}
        <div className="ac-inline">
          <Field label="Have a friend’s code?" placeholder="Add it" value={crewCode} onChange={e => setCrewCode(e.target.value.toUpperCase())} />
          <Button variant="outline" onClick={addCrewCode}>Add</Button>
        </div>
        {crewCodeMsg && <p role="status" className="ui-small">{crewCodeMsg}</p>}
      </WebSection>
    ) : null
  )
  return (
    <>
        {referral && (
          <div className="card" style={{ padding: '16px', marginBottom: '24px', cursor: 'default' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '6px' }}>
              <Icon name="users" size={20} style={{ color: 'var(--rum-text)' }} />
              <p style={{ fontSize: '17px', fontWeight: 700, color: 'var(--label-primary)' }}>{t('m.invite.title')}</p>
            </div>
            <p style={{ fontSize: '14px', color: 'var(--label-secondary)', marginBottom: '12px', lineHeight: 1.4 }}>
              {t('m.invite.body', { points: referral.pointsPerReferral })}
            </p>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <div style={{ flex: 1, padding: '10px 12px', borderRadius: '10px', background: 'var(--system-bg-secondary)' }}>
                <p style={{ fontSize: '11px', color: 'var(--label-secondary)' }}>{t('m.invite.code')}</p>
                <p className="num-font" style={{ fontSize: '17px', fontWeight: 700, color: 'var(--label-primary)', letterSpacing: '0.04em' }}>{referral.code}</p>
              </div>
              <button className="btn btn-primary has-short" onClick={shareInvite} style={{ padding: '0 14px', flexShrink: 0 }}>
                <Icon name="share" size={16} /> <span className="ui-btn-l">{inviteCopied ? '✓' : t('m.invite.share')}</span><span className="ui-btn-s" aria-hidden>{inviteCopied ? '✓' : t('m.events.share')}</span>
              </button>
            </div>
            {referral.invited > 0 && (
              <p className="num-font" style={{ fontSize: '12px', color: 'var(--label-secondary)', marginTop: '10px' }}>
                {t('m.invite.stats', { invited: referral.invited, rewarded: referral.rewarded, earned: referral.pointsEarned })} · {referral.invitesLeftThisYear} invites left this year
              </p>
            )}
            {referral.friends?.length > 0 && (
              <ul style={{ listStyle: 'none', padding: 0, margin: '10px 0 0' }}>
                {referral.friends.map(f => (
                  <li key={f.id} style={{ fontSize: '14px', color: 'var(--label-primary)', padding: '6px 0', borderTop: '1px solid var(--separator)' }}>{f.name} · {f.progress}</li>
                ))}
              </ul>
            )}
            <div style={{ display: 'flex', gap: '8px', marginTop: '12px' }}>
              <input aria-label="Add a friend's code" placeholder="Have a code? Add it" value={crewCode} onChange={e => setCrewCode(e.target.value.toUpperCase())} style={{ flex: 1, padding: '10px 12px', borderRadius: '10px', border: '1px solid var(--separator)', background: 'var(--system-bg-secondary)', fontSize: '15px' }} />
              <button className="btn" onClick={addCrewCode} style={{ padding: '0 14px' }}>Add</button>
            </div>
            {crewCodeMsg && <p role="status" style={{ fontSize: '13px', color: 'var(--label-secondary)', marginTop: '6px' }}>{crewCodeMsg}</p>}
          </div>
        )}
    </>
  )
}

/** The phone menu of account pages. */
export function AccountMenu({ a, web }: { a: Account; web?: boolean }) {
  const { menuItems } = a
  void web
  return (
    <>
        {menuItems.map((item, i) => {
          const row = (
            <div className="card" style={{
              padding: '16px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: '8px',
              minHeight: '44px'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                <Icon name={item.icon as any} size={20} style={{ color: 'var(--label-secondary)' }} />
                <span style={{ fontSize: '17px', fontWeight: 600, color: 'var(--label-primary)' }}>{item.label}</span>
              </div>
              <Icon name="chevronRight" size={16} style={{ color: 'var(--label-tertiary)' }} />
            </div>
          )

          if (item.href) {
            return (
              <Link key={i} href={item.href} style={{ textDecoration: 'none' }}>
                {row}
              </Link>
            )
          }

          return (
            <button key={i} className="tappable" onClick={item.onClick} style={{ display: 'block', width: '100%', background: 'none', border: 'none', padding: 0, textAlign: 'left', fontFamily: 'inherit', cursor: 'pointer' }}>
              {row}
            </button>
          )
        })}
    </>
  )
}

/** Language and the currency prices show in. */
export function LangCurrency({ a, web }: { a: Account; web?: boolean }) {
  const { currency, setCurrency, lang, setLang, t, rate } = a
  if (web) return (
    <>
      <ListRow title={t('m.profile.language')} sub={LANGS.map(c => LANG_NAMES[c]).join(', ')} trail={
        <Select label={t('m.profile.language')} className="ac-select" value={lang} onChange={e => setLang(e.target.value as typeof lang)}>
          {LANGS.map(code => <option key={code} value={code}>{LANG_NAMES[code]}</option>)}
        </Select>
      } />
      <ListRow title="Show prices in" sub={t('m.profile.rate', { rate: rate ?? '—' })} trail={
        <Segmented label={t('m.profile.currency')} value={currency} onChange={c => setCurrency(c)} options={[{ value: 'USD', label: 'US$' }, { value: 'JMD', label: 'J$' }]} />
      } />
    </>
  )
  return (
    <>
        <div className="card" style={{ padding: '12px 16px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px', marginBottom: '12px', cursor: 'default' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <Icon name="globe" size={20} style={{ color: 'var(--label-secondary)' }} />
            <span style={{ fontSize: '17px', fontWeight: 600, color: 'var(--label-primary)' }}>{t('m.profile.language')}</span>
          </div>
          <div role="group" aria-label={t('m.profile.language')} style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
            {LANGS.map(code => (
              <button
                key={code}
                onClick={() => setLang(code)}
                aria-pressed={lang === code}
                className={`chip ${lang === code ? 'active' : ''}`}
                style={{ minHeight: '36px', padding: '4px 12px' }}
              >
                {LANG_NAMES[code]}
              </button>
            ))}
          </div>
        </div>

        <div className="card" style={{ padding: '12px 16px', marginBottom: '12px', cursor: 'default' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <Icon name="wallet" size={20} style={{ color: 'var(--label-secondary)' }} />
              <span style={{ fontSize: '17px', fontWeight: 600, color: 'var(--label-primary)' }}>{t('m.profile.currency')}</span>
            </div>
            <div role="group" aria-label={t('m.profile.currency')} style={{ display: 'flex', gap: '4px' }}>
              {(['USD', 'JMD'] as const).map(c => (
                <button key={c} onClick={() => setCurrency(c)} aria-pressed={currency === c} className={`chip ${currency === c ? 'active' : ''}`} style={{ minHeight: '36px', padding: '4px 12px' }}>{c}</button>
              ))}
            </div>
          </div>
          <p className="num-font" style={{ fontSize: '12px', color: 'var(--label-secondary)', marginTop: '6px' }}>{t('m.profile.rate', { rate: rate ?? '—' })}</p>
        </div>
    </>
  )
}

/** Your trip dates (phone settings). */
export function TripLink({ a, web }: { a: Account; web?: boolean }) {
  const { t } = a
  void web
  return (
    <>
        <Link href="/trips" className="card" style={{ padding: '16px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px', textDecoration: 'none' }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <Icon name="calendar" size={20} style={{ color: 'var(--label-secondary)' }} />
            <span>
              <span style={{ display: 'block', fontSize: '17px', fontWeight: 600, color: 'var(--label-primary)' }}>{t('m.profile.tripTitle')}</span>
              <span style={{ display: 'block', fontSize: '12px', color: 'var(--label-secondary)' }}>{t('m.profile.tripSub')}</span>
            </span>
          </span>
          <Icon name="chevronRight" size={16} style={{ color: 'var(--label-tertiary)' }} />
        </Link>
    </>
  )
}

/** WhatsApp trip updates. */
export function WhatsappSetting({ a, web }: { a: Account; web?: boolean }) {
  const { whatsapp, setWhatsapp, whatsappMsg, t, saveWhatsapp } = a
  if (web) return (
    <>
      <ToggleRow title="WhatsApp" sub={t('m.profile.whatsappSub')} checked={whatsapp.on} disabled={!whatsapp.number.trim()} onChange={on => saveWhatsapp({ ...whatsapp, on })} />
      <div className="ac-inline">
        <Field label={t('m.profile.whatsappNumber')} type="tel" maxLength={24} autoComplete="tel" value={whatsapp.number} onChange={e => setWhatsapp({ ...whatsapp, number: e.target.value })} />
        <Button variant="outline" onClick={() => saveWhatsapp(whatsapp)}>{t('m.profile.save')}</Button>
      </div>
      {whatsappMsg && <p role="status" className="ui-small">{whatsappMsg}</p>}
    </>
  )
  return (
    <>
        <div className="card" style={{ padding: '12px 16px', marginBottom: '12px', cursor: 'default' }}>
          <p style={{ display: 'flex', alignItems: 'center', gap: '12px', fontSize: '17px', fontWeight: 600, color: 'var(--label-primary)' }}>
            <Icon name="send" size={20} style={{ color: 'var(--label-secondary)' }} /> WhatsApp
          </p>
          <p style={{ fontSize: '12px', color: 'var(--label-secondary)', margin: '2px 0 8px 32px' }}>{t('m.profile.whatsappSub')}</p>
          <input value={whatsapp.number} type="tel" maxLength={24} onChange={e => setWhatsapp({ ...whatsapp, number: e.target.value })} placeholder={t('m.profile.whatsappNumber')} aria-label={t('m.profile.whatsappNumber')} autoComplete="tel" style={fieldStyle} />
          <button role="switch" aria-checked={whatsapp.on} disabled={!whatsapp.number.trim()} onClick={() => saveWhatsapp({ ...whatsapp, on: !whatsapp.on })} style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', padding: '10px 0', background: 'none', border: 'none', borderTop: '0.5px solid var(--separator)', fontFamily: 'inherit', cursor: 'pointer', minHeight: '44px', opacity: whatsapp.number.trim() ? 1 : 0.5 }}>
            <span style={{ fontSize: '15px', color: 'var(--label-primary)', textAlign: 'left' }}>{t('m.profile.whatsappOn')}</span>
            <Switch on={whatsapp.on} />
          </button>
          <button className="btn btn-secondary" onClick={() => saveWhatsapp(whatsapp)} style={{ width: '100%' }}>{t('m.profile.save')}</button>
          {whatsappMsg && <p role="status" style={{ fontSize: '13px', color: 'var(--label-primary)', marginTop: '6px' }}>{whatsappMsg}</p>}
        </div>
    </>
  )
}

/** Theme: follow the device, Auto (sunset), light or dark. */
export function ThemeSetting({ a, web }: { a: Account; web?: boolean }) {
  const { theme, town, t, chooseTheme } = a
  if (web) return (
    <ListRow title={t('m.profile.theme')} sub={theme === 'auto' ? t('m.profile.themeAutoSub', { town: town.name }) : 'Light, dark, or dark after sunset'} trail={
      <Segmented label={t('m.profile.theme')} value={theme} onChange={m => chooseTheme(m)} options={(['system', 'auto', 'light', 'dark'] as const).map(mode => ({ value: mode, label: mode === 'system' ? t('m.theme.system') : t(`m.profile.theme.${mode}` as 'm.profile.theme.auto') }))} />
    } />
  )
  return (
    <>
        <div className="card" style={{ padding: '12px 16px', marginBottom: '12px', cursor: 'default' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <Icon name="moon" size={20} style={{ color: 'var(--label-secondary)' }} />
              <span style={{ fontSize: '17px', fontWeight: 600, color: 'var(--label-primary)' }}>{t('m.profile.theme')}</span>
            </span>
            <div role="radiogroup" aria-label={t('m.profile.theme')} style={{ display: 'flex', gap: '4px' }}>
              {(['system', 'auto', 'light', 'dark'] as const).map(mode => (
                <button key={mode} role="radio" aria-checked={theme === mode} onClick={() => chooseTheme(mode)} className={`chip ${theme === mode ? 'active' : ''}`} style={{ minHeight: '36px', padding: '4px 12px' }}>
                  {mode === 'system' ? t('m.theme.system') : t(`m.profile.theme.${mode}` as 'm.profile.theme.auto')}
                </button>
              ))}
            </div>
          </div>
          {theme === 'auto' && <p style={{ fontSize: '12px', color: 'var(--label-secondary)', marginTop: '6px' }}>{t('m.profile.themeAutoSub', { town: town.name })}</p>}
        </div>
    </>
  )
}

/** What ETA tells you about, and alerts on this device. */
export function NotifySettings({ a, web }: { a: Account; web?: boolean }) {
  const { user, notifications, alertsBusy, alertsError, t, toggleNotifications, toggleNotify } = a
  if (!user) return null
  if (web) return (
    <>
      {user && NOTIFY_TYPES.map(type => (
        <ToggleRow key={type} title={t(`m.profile.notif.${type}` as 'm.profile.notif.crew')} checked={user[NOTIFY_FIELD[type]] !== false} onChange={() => toggleNotify(type)} />
      ))}
      <ToggleRow title={alertsBusy ? t('m.profile.pushSetting') : t('m.profile.push')} sub={!pushSupported() && !notifications ? t('m.profile.pushIphone') : 'Alerts on this browser'} checked={notifications} disabled={alertsBusy} onChange={() => toggleNotifications()} />
      {alertsError && <p role="alert" className="ui-small" style={{ color: 'var(--bad-ink)' }}>{alertsError}</p>}
    </>
  )
  return (
    <>
        <div className="card" style={{ padding: '12px 16px', marginBottom: '12px', cursor: 'default' }}>
          <p style={{ display: 'flex', alignItems: 'center', gap: '12px', fontSize: '17px', fontWeight: 600, color: 'var(--label-primary)' }}>
            <Icon name="bell" size={20} style={{ color: 'var(--label-secondary)' }} /> {t('m.profile.notifTitle')}
          </p>
          <p style={{ fontSize: '12px', color: 'var(--label-secondary)', margin: '2px 0 8px 32px' }}>{t('m.profile.notifSub')}</p>
          {NOTIFY_TYPES.map(type => {
            const on = user[NOTIFY_FIELD[type]] !== false
            return (
              <button key={type} role="switch" aria-checked={on} onClick={() => toggleNotify(type)} style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', padding: '10px 0', background: 'none', border: 'none', borderTop: '0.5px solid var(--separator)', fontFamily: 'inherit', cursor: 'pointer', minHeight: '44px' }}>
                <span style={{ fontSize: '15px', color: 'var(--label-primary)', textAlign: 'left' }}>{t(`m.profile.notif.${type}` as 'm.profile.notif.crew')}</span>
                <Switch on={on} />
              </button>
            )
          })}
          <button role="switch" aria-checked={notifications} disabled={alertsBusy} onClick={toggleNotifications} style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', padding: '10px 0', background: 'none', border: 'none', borderTop: '0.5px solid var(--separator)', fontFamily: 'inherit', cursor: 'pointer', minHeight: '44px' }}>
            <span style={{ fontSize: '15px', fontWeight: 600, color: 'var(--label-primary)', textAlign: 'left' }}>{alertsBusy ? t('m.profile.pushSetting') : t('m.profile.push')}</span>
            <Switch on={notifications} />
          </button>
          {!pushSupported() && !notifications && <p style={{ fontSize: '12px', color: 'var(--label-secondary)' }}>{t('m.profile.pushIphone')}</p>}
          {alertsError && <p role="alert" style={{ fontSize: '13px', color: 'var(--error)' }}>{alertsError}</p>}
        </div>
    </>
  )
}

/** Low data: fewer videos. */
export function LowDataSetting({ a, web }: { a: Account; web?: boolean }) {
  const { t, lowData, setLowData } = a
  if (web) return (
    <ToggleRow title={t('m.profile.lowData')} sub={t('m.profile.lowDataSub')} checked={lowData} onChange={v => setLowData(v)} />
  )
  return (
    <>
        <button className="card" role="switch" aria-checked={lowData} onClick={() => setLowData(!lowData)} style={{ width: '100%', border: 'none', fontFamily: 'inherit', textAlign: 'left', padding: '16px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', cursor: 'pointer', marginBottom: '12px' }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <Icon name="video" size={20} style={{ color: 'var(--label-secondary)' }} />
            <span>
              <span style={{ display: 'block', fontSize: '17px', fontWeight: 600, color: 'var(--label-primary)' }}>{t('m.profile.lowData')}</span>
              <span style={{ display: 'block', fontSize: '12px', color: 'var(--label-secondary)' }}>{t('m.profile.lowDataSub')}</span>
            </span>
          </span>
          <Switch on={lowData} />
        </button>
    </>
  )
}

/** Who gets your live location if you tap I feel unsafe. */
export function EmergencyContact({ a, web }: { a: Account; web?: boolean }) {
  const { t, emergency, setEmergency, emergencyMsg, saveEmergency } = a
  if (web) return (
    <WebSection id="safety" title="Safety contact">
      <p className="ui-small" style={{ fontSize: 15 }}>{t('m.profile.emergencySub')}</p>
      <div className="ac-inline">
        <Field label={t('m.profile.emergencyName')} maxLength={60} autoComplete="off" value={emergency.name} onChange={e => setEmergency({ ...emergency, name: e.target.value })} />
        <Field label={t('m.profile.emergencyPhone')} type="tel" maxLength={24} autoComplete="off" value={emergency.phone} onChange={e => setEmergency({ ...emergency, phone: e.target.value })} />
        <Button variant="outline" onClick={saveEmergency}>{t('m.profile.save')}</Button>
      </div>
      {emergencyMsg && <p role="status" className="ui-small">{emergencyMsg}</p>}
    </WebSection>
  )
  return (
    <>
        <div className="card" style={{ padding: '12px 16px', marginBottom: '12px', cursor: 'default' }}>
          <p style={{ display: 'flex', alignItems: 'center', gap: '12px', fontSize: '17px', fontWeight: 600, color: 'var(--label-primary)' }}>
            <Icon name="shield" size={20} style={{ color: 'var(--label-secondary)' }} /> {t('m.profile.emergencyTitle')}
          </p>
          <p style={{ fontSize: '12px', color: 'var(--label-secondary)', margin: '2px 0 8px 32px' }}>{t('m.profile.emergencySub')}</p>
          <input value={emergency.name} maxLength={60} onChange={e => setEmergency({ ...emergency, name: e.target.value })} placeholder={t('m.profile.emergencyName')} aria-label={t('m.profile.emergencyName')} autoComplete="off" style={{ width: '100%', padding: '12px', borderRadius: '12px', border: '1px solid var(--separator)', background: 'var(--system-bg)', color: 'var(--label-primary)', fontSize: '16px', fontFamily: 'inherit', marginBottom: '8px' }} />
          <input value={emergency.phone} maxLength={24} type="tel" onChange={e => setEmergency({ ...emergency, phone: e.target.value })} placeholder={t('m.profile.emergencyPhone')} aria-label={t('m.profile.emergencyPhone')} autoComplete="off" style={{ width: '100%', padding: '12px', borderRadius: '12px', border: '1px solid var(--separator)', background: 'var(--system-bg)', color: 'var(--label-primary)', fontSize: '16px', fontFamily: 'inherit', marginBottom: '8px' }} />
          <button className="btn btn-secondary" onClick={saveEmergency} style={{ width: '100%' }}>{t('m.profile.save')}</button>
          {emergencyMsg && <p role="status" style={{ fontSize: '13px', color: 'var(--label-primary)', marginTop: '6px' }}>{emergencyMsg}</p>}
        </div>
    </>
  )
}

/** Download your data, or close the account. */
export function YourData({ a, web }: { a: Account; web?: boolean }) {
  const { t, setDeleteOpen, setDeleteText, setDeleteError, downloadData } = a
  if (web) return (
    <WebSection id="privacy" title="Privacy and data">
      <ListRow title="Verified 18+" sub="Optional ID check · a badge on your tickets" trail={<Button size="sm" variant="outline" href="/account/id-check">Open</Button>} />
      <ListRow title="Privacy" sub="Who sees what, and your choices" trail={<Button size="sm" variant="outline" href="/account/privacy">Open</Button>} />
      <ListRow title={t('m.profile.download')} sub="A copy of everything ETA holds about you" trail={<Button size="sm" variant="outline" onClick={downloadData}>Download</Button>} />
      <ListRow title={t('m.profile.delete')} sub="We show you what happens first" trail={<Button size="sm" variant="outline" onClick={() => { setDeleteText(''); setDeleteError(null); setDeleteOpen(true) }}>{t('m.profile.delete')}</Button>} />
    </WebSection>
  )
  return (
    <>
        <div className="card" style={{ padding: '12px 16px', marginBottom: '12px', cursor: 'default' }}>
          <p style={{ display: 'flex', alignItems: 'center', gap: '12px', fontSize: '17px', fontWeight: 600, color: 'var(--label-primary)', marginBottom: '8px' }}>
            <Icon name="lock" size={20} style={{ color: 'var(--label-secondary)' }} /> {t('m.profile.yourData')}
          </p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
            <button className="chip" onClick={downloadData}><Icon name="download" size={14} /> {t('m.profile.download')}</button>
            <button className="chip" onClick={() => { setDeleteText(''); setDeleteError(null); setDeleteOpen(true) }} style={{ color: 'var(--error)' }}><Icon name="trash" size={14} /> {t('m.profile.delete')}</button>
          </div>
        </div>
    </>
  )
}

/** Privacy, terms and the cancellation policy. */
export function LegalLinks({ a, web }: { a: Account; web?: boolean }) {
  const { t } = a
  if (web) return (
    <p className="ui-small ac-legal"><Link href="/privacy">{t('m.legal.privacy')}</Link> · <Link href="/terms">{t('m.legal.terms')}</Link> · <Link href="/policies/cancellation">{t('m.legal.cancellation')}</Link></p>
  )
  return (
    <>
        <div className="card" style={{ padding: '12px 16px', marginBottom: '12px', cursor: 'default' }}>
          <p style={{ display: 'flex', alignItems: 'center', gap: '12px', fontSize: '17px', fontWeight: 600, color: 'var(--label-primary)', marginBottom: '8px' }}>
            <Icon name="shield" size={20} style={{ color: 'var(--label-secondary)' }} /> {t('m.legal.section')}
          </p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
            <Link href="/privacy" className="chip" style={{ textDecoration: 'none' }}>{t('m.legal.privacy')}</Link>
            <Link href="/terms" className="chip" style={{ textDecoration: 'none' }}>{t('m.legal.terms')}</Link>
            <Link href="/policies/cancellation" className="chip" style={{ textDecoration: 'none' }}>{t('m.legal.cancellation')}</Link>
          </div>
        </div>
    </>
  )
}

/** Close the account: type DELETE to confirm. */
export function DeleteAccountSheet({ a, web }: { a: Account; web?: boolean }) {
  const { t, deleteOpen, setDeleteOpen, deleteText, setDeleteText, deleting, deleteError, deleteAccount } = a
  void web
  return (
    <>
      <div className={`bottom-sheet-overlay ${deleteOpen ? 'open' : ''}`} onClick={() => !deleting && setDeleteOpen(false)} style={{ zIndex: 650 }} />
      <div className={`bottom-sheet ${deleteOpen ? 'open' : ''}`} role="dialog" aria-modal="true" aria-label={t('m.profile.deleteTitle')} style={{ zIndex: 651 }}>
        <div className="sheet-grabber" />
        {deleteOpen && (
          <div style={{ padding: '0 20px 24px' }}>
            <h3 style={{ fontSize: '20px', fontWeight: 700, color: 'var(--error)', marginBottom: '8px' }}>{t('m.profile.deleteTitle')}</h3>
            <p style={{ fontSize: '14px', color: 'var(--label-primary)', lineHeight: 1.45, marginBottom: '14px' }}>{t('m.profile.deleteBody')}</p>
            <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: 'var(--label-secondary)', marginBottom: '6px' }} htmlFor="delete-confirm">{t('m.profile.deleteType')}</label>
            <input id="delete-confirm" value={deleteText} onChange={e => setDeleteText(e.target.value)} autoCapitalize="characters" autoComplete="off" style={{ width: '100%', padding: '12px', borderRadius: '12px', border: '1px solid var(--separator)', background: 'var(--system-bg)', color: 'var(--label-primary)', fontSize: '16px', fontFamily: 'inherit', marginBottom: '12px' }} />
            {deleteError && <p role="alert" style={{ fontSize: '13px', color: 'var(--error)', marginBottom: '8px' }}>{deleteError}</p>}
            <div style={{ display: 'flex', gap: '8px' }}>
              <button className="btn btn-tertiary" onClick={() => setDeleteOpen(false)} disabled={deleting} style={{ flex: 1 }}>{t('m.book.cancel')}</button>
              <button className="btn btn-primary" onClick={deleteAccount} disabled={deleting || deleteText.trim().toUpperCase() !== 'DELETE'} style={{ flex: 2, background: 'var(--error-fill)' }}>{deleting ? '…' : t('m.profile.deleteConfirm')}</button>
            </div>
          </div>
        )}
      </div>
    </>
  )
}

/** Edit name, home country, Instagram and bio. */
export function EditProfileSheet({ a, web }: { a: Account; web?: boolean }) {
  const { editOpen, setEditOpen, form, setForm, saving, saveError, t, saveProfile } = a
  void web
  return (
    <>
      <div className={`bottom-sheet-overlay ${editOpen ? 'open' : ''}`} onClick={() => setEditOpen(false)} />
      <div className={`bottom-sheet ${editOpen ? 'open' : ''}`} role="dialog" aria-modal="true" aria-label={t('m.profile.edit')}>
        <div className="sheet-grabber" />
        {editOpen && (
          <div style={{ padding: '0 20px 24px' }}>
            <h3 style={{ fontSize: '20px', fontWeight: 700, color: 'var(--label-primary)', marginBottom: '16px' }}>{t('m.profile.edit')}</h3>
            {([['name', t('m.profile.name'), 60], ['homeCountry', t('m.profile.homeCountry'), 60]] as const).map(([key, label, max]) => (
              <label key={key} style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: 'var(--label-secondary)', marginBottom: '12px' }}>
                {label}
                <input value={form[key]} maxLength={max} onChange={e => setForm({ ...form, [key]: e.target.value })} style={{ width: '100%', marginTop: '6px', padding: '12px', borderRadius: '12px', border: '1px solid var(--separator)', background: 'var(--system-bg)', color: 'var(--label-primary)', fontSize: '16px', fontFamily: 'inherit' }} />
              </label>
            ))}
            <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: 'var(--label-secondary)', marginBottom: '12px' }}>
              {t('m.profile.instagram')}
              <input value={form.instagramHandle} maxLength={40} onChange={e => setForm({ ...form, instagramHandle: e.target.value })} placeholder="@yourname" autoCapitalize="none" autoCorrect="off" style={{ width: '100%', marginTop: '6px', padding: '12px', borderRadius: '12px', border: '1px solid var(--separator)', background: 'var(--system-bg)', color: 'var(--label-primary)', fontSize: '16px', fontFamily: 'inherit' }} />
              <span style={{ display: 'block', fontSize: '12px', fontWeight: 400, marginTop: '4px' }}>{t('m.profile.instagramSub')}</span>
            </label>
            <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: 'var(--label-secondary)', marginBottom: '12px' }}>
              {t('m.profile.bio')}
              <textarea value={form.bio} maxLength={280} rows={3} onChange={e => setForm({ ...form, bio: e.target.value })} style={{ width: '100%', marginTop: '6px', padding: '12px', borderRadius: '12px', border: '1px solid var(--separator)', background: 'var(--system-bg)', color: 'var(--label-primary)', fontSize: '16px', fontFamily: 'inherit', resize: 'vertical' }} />
            </label>
            {saveError && <p role="alert" style={{ fontSize: '13px', color: 'var(--error)', marginBottom: '8px' }}>{saveError}</p>}
            <button className="btn btn-primary" onClick={saveProfile} disabled={saving || !form.name.trim()} style={{ width: '100%' }}>{saving ? '…' : t('m.profile.save')}</button>
          </div>
        )}
      </div>
    </>
  )
}

/** Sign-in and security, summarised (web). The full page is /account/security. */
export function SecuritySection({ a }: { a: Account }) {
  const { user } = a
  if (!user) return null
  return (
    <WebSection id="security" title="Sign-in and security">
      <ListRow title="Email" sub={<>{user.email}{user.emailVerifiedAt ? ' · verified' : ' · not verified yet'}</>} trail={<Button size="sm" variant="outline" href="/account/security">Edit</Button>} />
      <ListRow title="Phone" sub={user.phone ? `${user.phone} · needed when money moves` : 'Add one: it’s needed when money moves'} trail={<Button size="sm" variant="outline" href="/account/security">{user.phone ? 'Edit' : 'Add'}</Button>} />
      <ListRow title="Confirm it’s you" sub="For refunds, sending tickets, and email or phone changes" trail={<StatusTag tone="ok">On</StatusTag>} />
      <ListRow title="Signed in" sub="Your phones and browsers" trail={<Button size="sm" variant="outline" href="/account/security">Manage</Button>} />
    </WebSection>
  )
}

/** ETA Business, or "Add your business" (web). */
export function BusinessBanner({ a }: { a: Account }) {
  const { user } = a
  const owner = user && (user.role === 'VENDOR' || user.role === 'ADMIN')
  return (
    <div id="business" className="ac-biz">
      <Icon name="marketplace" size={22} />
      <span className="tp-t"><b>{owner ? 'ETA Business' : 'Run a business in Jamaica?'}</b><small>{owner ? 'Switch to your business any time with this same account.' : 'Add it to ETA with this same account. Owners switch between guest and business any time.'}</small></span>
      <Button href={owner ? '/biz' : '/web/for-vendors'}>{owner ? 'Open ETA Business' : 'Add your business'}</Button>
    </div>
  )
}

export { WebSection }
