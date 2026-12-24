'use client'

// The business side's frame and shared helpers (redesign, experience plan
// "Navigation Map"): one context per business with its details and the
// requests waiting, the sidebar from 900 px and five tabs below, the page
// header with the page's main action at top right, and the keyboard
// shortcuts (Q shows the QR, / searches). Full-screen moments (Show QR,
// Paid, Door mode) render without the frame.
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { getCurrentUser } from '@/lib/auth-client'
import { currentRate, useCurrency } from '@/lib/currency'
import { errorText } from '@/lib/errors'
import Icon from '@/lib/icons'
import { BizSidebar, BizTabBar, Banner, Button, ErrorBox, Field, Kbd, Skeleton, Avatar, useMe, type BizSection, type BizNavBusiness } from '@/components/ui'
import { apiJson, type Business } from './biz-client'

export { apiJson }

interface BizValue {
  biz: Business | null
  error: string | null
  can: (perm: string) => boolean
  reload: () => Promise<void>
  /** Booking requests waiting for an answer (badge on Calendar). */
  waiting: number
  setWaiting: (n: number) => void
}

const Ctx = createContext<BizValue | null>(null)

export function useBiz(): BizValue {
  const v = useContext(Ctx)
  if (!v) throw new Error('useBiz outside BizProvider')
  return v
}

/** Cents (US) in the member's chosen currency, as everywhere else in ETA. */
export function useMoney() {
  const { format } = useCurrency()
  return useCallback((cents: number) => {
    const s = format(Math.abs(cents) / 100)
    return `${cents < 0 ? '−' : ''}${s.replace(/\.00$/, '')}`
  }, [format])
}

/**
 * Typing an amount in the member's chosen currency (US$ or J$). Amounts are
 * stored in US dollars; J$ is converted at today's rate.
 */
export function useMoneyInput() {
  const { currency } = useCurrency()
  const jmd = currency === 'JMD'
  return useMemo(() => ({
    sign: jmd ? 'J$' : 'US$',
    /** US dollars → the text to show in the field. */
    show: (usd: number | null | undefined) => (usd == null ? '' : String(jmd ? Math.round(usd * currentRate()) : Math.round(usd * 100) / 100)),
    /** Field text → US dollars (null when empty). */
    read: (text: string) => { const t = text.replace(/[^\d.]/g, ''); if (t === '') return null; const n = Number(t); return Number.isFinite(n) ? Math.round((jmd ? n / currentRate() : n) * 100) / 100 : null },
    hint: jmd ? `Kept in US$ at today’s rate (US$1 ≈ J$${Math.round(currentRate())}). Each guest sees their own currency.` : 'Each guest sees it in their own currency.',
  }), [jmd])
}

/** An amount field in the member's currency that reports US dollars. */
export function MoneyField({ label, usd, onUsd, hint, autoFocus }: { label: string; usd: number | null | undefined; onUsd: (usd: number | null) => void; hint?: string; autoFocus?: boolean }) {
  const m = useMoneyInput()
  const [text, setText] = useState(() => m.show(usd))
  // Follow changes from outside (another item picked, currency switched), not our own typing.
  useEffect(() => { if (m.read(text) !== (usd ?? null)) setText(m.show(usd)) }, [usd, m]) // eslint-disable-line react-hooks/exhaustive-deps
  return <Field label={`${label} (${m.sign})`} inputMode="decimal" autoFocus={autoFocus} value={text} hint={hint ?? m.hint}
    onChange={e => { const t = e.target.value.replace(/[^\d.]/g, ''); setText(t); onUsd(m.read(t)) }} />
}

export const jmClock = (iso: string) => new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Jamaica' }).replace(' AM', ' am').replace(' PM', ' pm')
export const jmDayLabel = (iso: string | Date, opts: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short' }) => new Date(iso).toLocaleDateString('en-GB', { ...opts, timeZone: 'America/Jamaica' })
export const jmDayKey = (d: Date | string = new Date()) => new Date(d).toLocaleDateString('en-CA', { timeZone: 'America/Jamaica' })

/** "1 h 42 m left" until a deadline, or null once it's passed. */
export function leftUntil(iso: string | null | undefined, now = Date.now()): string | null {
  if (!iso) return null
  const ms = Date.parse(iso) - now
  if (ms <= 0) return null
  const m = Math.round(ms / 60000)
  return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} m left` : `${m} m left`
}

const FULL_SCREEN = [/\/qr$/, /\/paid$/, /\/door$/]

export function sectionOf(pathname: string): BizSection {
  const seg = pathname.split('/')[3] ?? ''
  if (seg === 'calendar' || seg === 'availability') return 'calendar'
  if (seg === 'events') return 'events'
  if (seg === 'listing') return 'listing'
  if (seg === 'deals') return 'deals'
  if (seg === 'money') return 'money'
  if (seg === 'team') return 'team'
  if (seg === 'settings') return 'settings'
  if (seg === 'menu') return 'menu'
  return 'today'
}

function openText(b: Business): { text: string; tone: 'ok' | 'bad' | 'due' } {
  if (b.state === 'APPLIED' || b.state === 'APPROVED') return { text: 'In review', tone: 'due' }
  if (b.state === 'PAUSED') return { text: 'Paused', tone: 'bad' }
  if (b.state === 'DECLINED' || b.state === 'REMOVED') return { text: b.state === 'DECLINED' ? 'Not approved' : 'Removed', tone: 'bad' }
  if (b.closedToday) return { text: 'Closed today', tone: 'bad' }
  const day = new Date().toLocaleDateString('en-US', { weekday: 'short', timeZone: 'America/Jamaica' }).toLowerCase().slice(0, 3)
  const slots = b.hours?.[day] ?? []
  const last = slots[slots.length - 1]
  if (!last) return { text: 'Open', tone: 'ok' }
  const [h, m] = last[1].split(':').map(Number)
  const close = new Date(2000, 0, 1, h, m).toLocaleTimeString('en-US', { hour: 'numeric', minute: m ? '2-digit' : undefined }).replace(' AM', ' am').replace(' PM', ' pm')
  return { text: `Open · closes ${close}`, tone: 'ok' }
}

export function navBusiness(b: Business): BizNavBusiness {
  const o = openText(b)
  return { id: b.id, name: b.name, image: b.images[0] ?? null, status: o.text, statusTone: o.tone, permissions: b.permissions, hasEvents: b.businessTypes.includes('PROMOTER') }
}

export function BizProvider({ id, children }: { id: string; children: ReactNode }) {
  const router = useRouter()
  const pathname = usePathname() ?? ''
  const [biz, setBiz] = useState<Business | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [waiting, setWaiting] = useState(0)

  const reload = useCallback(async () => {
    try {
      const r = await apiJson<{ business: Business }>(`/api/biz/${id}`)
      setBiz(r.business); setError(null)
      if (r.business.permissions.includes('bookings') && r.business.permissions.includes('take_payments')) {
        apiJson<{ requests: unknown[] }>(`/api/biz/${id}/today`).then(t => setWaiting(t.requests.length)).catch(() => {})
      }
    } catch (e) { setError(errorText(e, 'en')) }
  }, [id])

  useEffect(() => {
    if (!getCurrentUser()) { router.replace(`/login?next=${encodeURIComponent(pathname)}`); return }
    void reload()
  }, [reload]) // eslint-disable-line react-hooks/exhaustive-deps

  // Q shows the QR from anywhere on the business side (web).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (/INPUT|TEXTAREA|SELECT/.test(t.tagName) || t.isContentEditable || e.metaKey || e.ctrlKey || e.altKey) return
      if ((e.key === 'q' || e.key === 'Q') && biz?.permissions.includes('take_payments')) { e.preventDefault(); router.push(`/biz/${id}/qr`) }
      if (e.key === '/') { const s = document.getElementById('biz-search'); if (s) { e.preventDefault(); s.focus() } }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [biz, id, router])

  const can = useCallback((p: string) => Boolean(biz?.permissions.includes(p)), [biz])
  const value = useMemo(() => ({ biz, error, can, reload, waiting, setWaiting }), [biz, error, can, reload, waiting])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

/** The frame around every business screen: sidebar + top bar (web), tabs (phone). */
export function BizFrame({ children }: { children: ReactNode }) {
  const pathname = usePathname() ?? ''
  const { biz, error, reload, waiting } = useBiz()
  const { me } = useMe()
  const router = useRouter()
  const [switching, setSwitching] = useState(false)
  if (FULL_SCREEN.some(r => r.test(pathname))) return <>{children}</>
  if (error && !biz) return <div className="biz-full ui" style={{ padding: 24 }}><ErrorBox text={error} onRetry={() => void reload()} /></div>
  if (!biz) {
    return (
      <div className="biz-frame ui" aria-busy="true">
        <div className="biz-phone-main" style={{ paddingTop: 24 }}><Skeleton h={34} w="50%" /><Skeleton h={150} r={22} /><Skeleton h={220} r={18} /></div>
      </div>
    )
  }
  const nav = navBusiness(biz)
  const active = sectionOf(pathname)
  return (
    <div className="biz-frame ui">
      <BizSidebar business={nav} active={active} badges={{ calendar: waiting }} onSwitch={() => setSwitching(true)} />
      <div className="biz-body">
        <div className="biz-topbar">
          <label className="ui-search" style={{ flex: 1, maxWidth: 420 }}>
            <Icon name="search" size={17} />
            <input id="biz-search" type="search" placeholder="Search bookings, guests, payments" aria-label="Search bookings, guests, payments"
              onKeyDown={e => { if (e.key === 'Enter' && e.currentTarget.value.trim()) router.push(`/biz/${biz.id}/calendar?q=${encodeURIComponent(e.currentTarget.value.trim())}`) }} />
            <Kbd>/</Kbd>
          </label>
          <span style={{ marginLeft: 'auto' }} />
          <Link href="/notifications" className="ui-iconbtn sm" aria-label="Notifications" style={{ background: 'var(--bg)' }}><Icon name="bell" size={19} /></Link>
          {me && <Avatar name={me.name} src={me.avatarUrl} size={38} />}
        </div>
        <div className="biz-main">
          <div className="biz-phone-main">{children}</div>
        </div>
      </div>
      <BizTabBar business={nav} active={active} badges={{ calendar: waiting }} />
      {switching && <SwitchSheet onClose={() => setSwitching(false)} current={biz.id} />}
    </div>
  )
}

/** The account switch: the guest side, other businesses, Admin. */
export function SwitchSheet({ onClose, current }: { onClose: () => void; current: string }) {
  const [list, setList] = useState<{ admin: boolean; businesses: Business[] } | null>(null)
  useEffect(() => { apiJson<{ admin: boolean; businesses: Business[] }>('/api/biz/businesses').then(setList).catch(() => setList({ admin: false, businesses: [] })) }, [])
  return (
    <div className="ui">
      <div className="ui-dim" onClick={onClose} aria-hidden="true" />
      <div className="ui-sheet" role="dialog" aria-modal="true" aria-label="Switch">
        <span className="ui-grab" aria-hidden="true" />
        <div className="ui-between"><h2 className="ui-t2">Switch to</h2><button type="button" className="ui-iconbtn sm" aria-label="Close" onClick={onClose}><Icon name="close" size={18} /></button></div>
        <div className="ui-list line">
          <Link href="/" className="ui-row"><span className="ui-row-lead"><Icon name="user" size={20} /></span><span className="ui-row-main"><span className="ui-row-title">Your guest account</span><span className="ui-row-sub">Explore, book and pay as a guest</span></span><Icon name="chevronRight" size={18} /></Link>
          {list?.businesses.filter(b => b.id !== current).map(b => (
            <Link key={b.id} href={`/biz/${b.id}`} className="ui-row" onClick={onClose}><span className="ui-row-lead"><Avatar name={b.name} src={b.images[0]} size={36} /></span><span className="ui-row-main"><span className="ui-row-title">{b.name}</span><span className="ui-row-sub">{b.role?.toLowerCase()}</span></span><Icon name="chevronRight" size={18} /></Link>
          ))}
          {list?.admin && <Link href="/biz/admin" className="ui-row"><span className="ui-row-lead"><Icon name="shield" size={20} /></span><span className="ui-row-main"><span className="ui-row-title">ETA admin</span><span className="ui-row-sub">The work queue</span></span><Icon name="chevronRight" size={18} /></Link>}
        </div>
      </div>
    </div>
  )
}

/** A page's title row: eyebrow and title on the left, the page's actions at top right. */
export function PageHead({ eyebrow, title, actions, back }: { eyebrow?: ReactNode; title: ReactNode; actions?: ReactNode; back?: string }) {
  return (
    <div className="ui-between" style={{ alignItems: 'flex-end', flexWrap: 'wrap', gap: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
        {back && <Link href={back} className="ui-iconbtn" aria-label="Back"><Icon name="back" size={19} /></Link>}
        <div style={{ minWidth: 0 }}>
          {eyebrow && <span className="ui-eyebrow">{eyebrow}</span>}
          <h1 className="ui-t1 biz-h1">{title}</h1>
        </div>
      </div>
      {actions && <div className="ui-hstack" style={{ flexWrap: 'wrap' }}>{actions}</div>}
    </div>
  )
}

/** Paused or in review: a gold banner with the reason and the one thing that fixes it. */
export function StateBanner({ biz }: { biz: Business }) {
  if (biz.state === 'APPLIED' || biz.state === 'APPROVED') {
    return <Banner tone="gold" icon="clock" action={<Button size="sm" variant="dark" href={`/biz/${biz.id}/listing`}>Finish my page</Button>}>
      {biz.state === 'APPLIED' ? 'In review · ETA calls or visits within 7 days. Guests can’t see you yet.' : 'Approved · finish the checklist to go live.'}
    </Banner>
  }
  if (biz.state === 'PAUSED') return <Banner tone="gold" icon="flag" action={<Button size="sm" variant="dark" href={`/biz/${biz.id}/settings`}>Reopen</Button>}>Paused{biz.stateReason ? ` · ${biz.stateReason}` : ''} · guests can’t see you or book.</Banner>
  if (biz.state === 'DECLINED') return <Banner tone="bad" icon="flag">Not approved{biz.stateReason ? ` · ${biz.stateReason}` : ''}. Fix it and apply again.</Banner>
  if (biz.state === 'REMOVED') return <Banner tone="bad" icon="flag">Removed from ETA. Money already owed to you is still paid out.</Banner>
  return null
}
