// components/ui/BizNav.tsx — the business side's navigation: a fixed
// sidebar from 900 px wide, five phone tabs below that. Same sections, same
// names, same order (experience plan, Navigation Map). A section the role
// can't use is hidden, not greyed out.
'use client'

import Link from 'next/link'
import type { ReactNode } from 'react'
import { Kbd } from './Button'

export type BizSection = 'today' | 'calendar' | 'events' | 'listing' | 'deals' | 'money' | 'team' | 'settings' | 'menu'

export interface BizNavBusiness {
  id: string
  name: string
  image?: string | null
  /** "Open · closes 11 pm", "Closed today", "In review". */
  status?: string
  statusTone?: 'ok' | 'bad' | 'due'
  permissions: string[]
  /** Promoters, or anyone with events. */
  hasEvents?: boolean
}

const I = (d: ReactNode) => <svg width={19} height={19} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>

export const BIZ_ICONS: Record<BizSection | 'qr' | 'guest', ReactNode> = {
  today: I(<><rect x="4" y="4" width="7" height="7" rx="2" /><rect x="13" y="4" width="7" height="7" rx="2" /><rect x="4" y="13" width="7" height="7" rx="2" /><rect x="13" y="13" width="7" height="7" rx="2" /></>),
  calendar: I(<><rect x="3.5" y="5" width="17" height="15" rx="3" /><path d="M3.5 10h17M8 3v4M16 3v4" /></>),
  events: I(<><path d="M4 7h16v3a2 2 0 0 0 0 4v3H4v-3a2 2 0 0 0 0-4z" /><path d="M14 7v10" strokeDasharray="2 2" /></>),
  listing: I(<path d="M4 10l1.5-5h13L20 10M4 10v10h16V10M4 10h16M9 20v-5h6v5" />),
  deals: I(<path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.9 6.8 19.6l1-5.8L3.5 9.7l5.9-.8z" />),
  money: I(<><rect x="3" y="6" width="18" height="13" rx="3" /><path d="M16 12.5h2" /><path d="M6 6V5a2 2 0 0 1 2-2h9" /></>),
  team: I(<><circle cx="12" cy="8" r="4" /><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" /></>),
  settings: I(<><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></>),
  menu: I(<path d="M4 7h16M4 12h16M4 17h16" />),
  qr: I(<><rect x="4" y="4" width="6" height="6" rx="1" /><rect x="14" y="4" width="6" height="6" rx="1" /><rect x="4" y="14" width="6" height="6" rx="1" /><path d="M14 14h2v2M18 14h2M14 18v2h2M18 18h2v2" /></>),
  guest: I(<><circle cx="12" cy="8" r="4" /><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" /></>),
}

const has = (b: BizNavBusiness, p: string) => b.permissions.includes(p)

export function bizSections(b: BizNavBusiness): Array<{ key: BizSection; label: string; href: string }> {
  const base = `/biz/${b.id}`
  const all: Array<{ key: BizSection; label: string; href: string; show: boolean }> = [
    { key: 'today', label: 'Today', href: base, show: has(b, 'take_payments') || has(b, 'bookings') || has(b, 'see_money') },
    { key: 'calendar', label: 'Calendar', href: `${base}/calendar`, show: has(b, 'bookings') },
    { key: 'events', label: 'Events', href: `${base}/events`, show: (b.hasEvents ?? true) && (has(b, 'edit_listing') || has(b, 'door')) },
    { key: 'listing', label: 'Listing', href: `${base}/listing`, show: has(b, 'edit_listing') },
    { key: 'deals', label: 'Deals and rewards', href: `${base}/deals`, show: has(b, 'edit_listing') },
    { key: 'money', label: 'Money', href: `${base}/money`, show: has(b, 'see_money') || has(b, 'take_payments') },
    { key: 'team', label: 'Team', href: `${base}/team`, show: has(b, 'owner') },
    { key: 'settings', label: 'Settings', href: `${base}/settings`, show: true },
  ]
  return all.filter(s => s.show)
}

export function BizSidebar({ business, active, badges = {}, onSwitch }: {
  business: BizNavBusiness; active: BizSection; badges?: Partial<Record<BizSection, number>>; onSwitch?: () => void
}) {
  const dot = business.statusTone === 'bad' ? 'var(--bad)' : business.statusTone === 'due' ? 'var(--gold)' : 'var(--ok)'
  return (
    <nav aria-label="Business" className="biz-side">
      <div className="biz-side-hero">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {business.image && <img src={business.image} alt="" />}
        <span>
          <b>{business.name}</b>
          {business.status && <span style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 6 }}><span style={{ width: 8, height: 8, borderRadius: 4, background: dot }} />{business.status}</span>}
        </span>
        {onSwitch && <button type="button" className="biz-side-switch" onClick={onSwitch} aria-label="Switch business or side">Switch<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg></button>}
      </div>
      {bizSections(business).map(s => (
        <Link key={s.key} href={s.href} className="biz-nav" aria-current={s.key === active ? 'page' : undefined}>
          {BIZ_ICONS[s.key]}<span className="ui-grow">{s.label}</span>
          {badges[s.key] ? <span className="biz-badge" aria-label={`${badges[s.key]} waiting`}>{badges[s.key]}</span> : null}
        </Link>
      ))}
      <div style={{ flex: 1, minHeight: 20 }} />
      {has(business, 'take_payments') && (
        <Link href={`/biz/${business.id}/qr`} className="ui-btn gold" style={{ height: 52, fontSize: 16 }}>{BIZ_ICONS.qr}Get paid<Kbd>Q</Kbd></Link>
      )}
      <Link href="/" className="ui-btn outline sm" style={{ marginTop: 8, height: 42 }}>{BIZ_ICONS.guest}Switch to guest</Link>
    </nav>
  )
}

const TAB_ICON: Record<'today' | 'calendar' | 'listing' | 'money' | 'menu', ReactNode> = {
  today: <svg width="25" height="25" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 11l9-7 9 7v9a1 1 0 01-1 1h-5v-6H9v6H4a1 1 0 01-1-1z" /></svg>,
  calendar: <svg width="25" height="25" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M16 3v4M8 3v4M3 10h18" /></svg>,
  listing: <svg width="25" height="25" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 9l1.5-5h15L21 9" /><path d="M5 12v8h14v-8" /><path d="M3 9a3 3 0 006 0 3 3 0 006 0 3 3 0 006 0" /></svg>,
  money: <svg width="25" height="25" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="2" y="6" width="20" height="13" rx="2" /><circle cx="12" cy="12.5" r="2.5" /><path d="M6 10v.01M18 15v.01" /></svg>,
  menu: <svg width="25" height="25" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" /></svg>,
}

/** Five phone tabs: Today, Calendar, Listing, Money, Menu. Events lives in Calendar and Menu. */
export function BizTabBar({ business, active, badges = {} }: { business: BizNavBusiness; active: BizSection; badges?: Partial<Record<BizSection, number>> }) {
  const base = `/biz/${business.id}`
  const tabs: Array<{ key: 'today' | 'calendar' | 'listing' | 'money' | 'menu'; label: string; href: string; show: boolean }> = [
    { key: 'today', label: 'Today', href: base, show: true },
    { key: 'calendar', label: 'Calendar', href: `${base}/calendar`, show: has(business, 'bookings') },
    { key: 'listing', label: 'Listing', href: `${base}/listing`, show: has(business, 'edit_listing') },
    { key: 'money', label: 'Money', href: `${base}/money`, show: has(business, 'see_money') || has(business, 'take_payments') },
    { key: 'menu', label: 'Menu', href: `${base}/menu`, show: true },
  ]
  const shown = tabs.filter(t => t.show)
  const menuKeys: BizSection[] = ['menu', 'events', 'deals', 'team', 'settings']
  return (
    <nav aria-label="Business" className="biz-tabs ui" style={{ gridTemplateColumns: `repeat(${shown.length}, minmax(0, 1fr))` }}>
      {shown.map(t => {
        const on = t.key === active || (t.key === 'menu' && menuKeys.includes(active))
        return (
          <Link key={t.key} href={t.href} className="biz-tab" aria-current={on ? 'page' : undefined} style={{ position: 'relative' }}>
            {TAB_ICON[t.key]}{t.label}
            {badges[t.key] ? <span className="biz-badge" style={{ position: 'absolute', top: 6, left: '55%', minWidth: 18, height: 18, fontSize: 11 }} aria-label={`${badges[t.key]} waiting`}>{badges[t.key]}</span> : null}
          </Link>
        )
      })}
    </nav>
  )
}
