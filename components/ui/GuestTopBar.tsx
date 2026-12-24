// components/ui/GuestTopBar.tsx — the one top bar on every guest page from
// 900 px wide (below that the phone tab bar stays). Left: logo, location,
// search. Middle: Home, Experiences, Market, Events. Right, signed in: the
// trip-day chip, points, wallet, alerts and the account menu (the phone's
// Scan & Pay and Profile tabs live in the wallet and that menu). Signed out:
// For businesses, language and currency, Log in, Sign up.
'use client'

import SearchOverlay from './SearchOverlay'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import Icon from '@/lib/icons'
import { useRegion } from '@/components/RegionProvider'
import { PARISHES, type CityCode } from '@/lib/regions'
import { currentRate, useCurrency } from '@/lib/currency'
import { useLang } from '@/lib/i18n-client'
import { LANGS, type Lang } from '@/lib/i18n'
import { useTripMode } from '@/lib/trip-mode'
import { apiJson } from '@/lib/api-client'
import { logout } from '@/lib/auth-client'
import { Button, Kbd, cls } from './Button'
import { Chip, Chips } from './Chip'
import { Avatar } from './Card'
import { Segmented } from './Field'
import { useMe } from './useMe'

const NAV = [
  { href: '/', label: 'Home', match: (p: string) => p === '/' },
  { href: '/experiences', label: 'Experiences', match: (p: string) => p.startsWith('/experiences') || p.startsWith('/explore') || p.startsWith('/photospot') },
  { href: '/marketplace', label: 'Market', match: (p: string) => p.startsWith('/marketplace') || p.startsWith('/vendor') || p.startsWith('/accommodations') },
  { href: '/events', label: 'Events', match: (p: string) => p.startsWith('/events') },
]

const LANG_NAME: Record<Lang, string> = { en: 'English', es: 'Español', de: 'Deutsch', fr: 'Français' }

type Pop = 'loc' | 'acct' | 'bell' | 'lang' | null

interface Note { id: string; type: string | null; title: string | null; body: string | null; url: string | null; readAt: string | null; createdAt: string }

/** One icon and colour per notification type (lib/notify.ts types; GuestWebShell mock-up). */
const NOTE_LOOK: Record<string, { icon: string; tone: 'gold' | 'rum' | 'ok' | 'grey' }> = {
  live: { icon: 'star', tone: 'gold' },
  deals: { icon: 'gift', tone: 'gold' },
  events: { icon: 'ticket', tone: 'rum' },
  bookings: { icon: 'calendar', tone: 'rum' },
  crew: { icon: 'users', tone: 'ok' },
  trips: { icon: 'plane', tone: 'grey' }
}
const noteLook = (type: string | null) => NOTE_LOOK[type ?? ''] ?? { icon: 'bell', tone: 'grey' as const }

function ago(iso: string) {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000)
  if (m < 60) return `${Math.max(1, m)} min`
  if (m < 24 * 60) return `${Math.round(m / 60)} h`
  if (m < 48 * 60) return 'Yesterday'
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
}

export function GuestTopBar() {
  const pathname = usePathname() ?? '/'
  const router = useRouter()
  const { me } = useMe()
  const { town, city, setCity, locateMe } = useRegion()
  const { currency, setCurrency, format } = useCurrency()
  const { lang, setLang } = useLang()
  const { progress, trip } = useTripMode()
  const [pop, setPop] = useState<Pop>(null)
  const [notes, setNotes] = useState<{ items: Note[]; unread: number } | null>(null)
  const [townQuery, setTownQuery] = useState('')
  const [locErr, setLocErr] = useState<string | null>(null)
  const barRef = useRef<HTMLElement>(null)
  const [searchOpen, setSearchOpen] = useState(false)

  // "/" opens search from anywhere that isn't a text box.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPop(null)
      const t = e.target as HTMLElement
      if (e.key === '/' && !e.metaKey && !e.ctrlKey && !/INPUT|TEXTAREA|SELECT/.test(t.tagName) && !t.isContentEditable && window.innerWidth >= 900) {
        e.preventDefault()
        setPop(null)
        setSearchOpen(true)
      }
    }
    const onDown = (e: MouseEvent) => { if (barRef.current && !barRef.current.contains(e.target as Node)) setPop(null) }
    document.addEventListener('keydown', onKey)
    document.addEventListener('mousedown', onDown)
    return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('mousedown', onDown) }
  }, [router])

  useEffect(() => { setPop(null); setSearchOpen(false) }, [pathname])

  useEffect(() => {
    if (!me) { setNotes(null); return }
    apiJson<{ items: Note[]; unread: number }>('/api/notifications').then(setNotes).catch(() => {})
  }, [me, pathname])

  const openBell = () => {
    setPop(p => (p === 'bell' ? null : 'bell'))
    if (notes?.unread) apiJson('/api/notifications', { method: 'PATCH', body: {} }).then(() => setNotes(n => n && { ...n, unread: 0 })).catch(() => {})
  }

  const pickTown = (c: CityCode) => { setCity(c); setPop(null); setTownQuery('') }
  const q = townQuery.trim().toLowerCase()
  const parishes = PARISHES.map(p => ({ ...p, towns: p.towns.filter(t => !q || t.name.toLowerCase().includes(q) || p.name.toLowerCase().includes(q)) })).filter(p => p.towns.length)
  const tripTown = trip.stayCity ? PARISHES.flatMap(p => p.towns).find(t => t.city === trip.stayCity) : null

  const firstName = me?.name?.split(' ')[0] ?? ''

  return (
    <header ref={barRef} className="gw-bar ui" role="banner">
      <Link href="/" className="gw-logo" aria-label="ETA home">ETA</Link>
      <button type="button" className="gw-loc" aria-haspopup="dialog" aria-expanded={pop === 'loc'} onClick={() => setPop(p => (p === 'loc' ? null : 'loc'))}
        style={pathname === '/' ? undefined : { background: 'var(--card)', color: 'var(--ink)' }}>
        <Icon name="mapPin" size={16} />{town.name}<Icon name="chevronDown" size={14} />
      </button>
      <button type="button" className="ui-search gw-search" aria-label="Search (press /)" aria-haspopup="dialog" aria-expanded={searchOpen} onClick={() => { setPop(null); setSearchOpen(true) }}>
        <Icon name="search" size={17} /><span className="ui-trunc">Search</span><span style={{ marginLeft: 'auto' }}><Kbd>/</Kbd></span>
      </button>
      <SearchOverlay open={searchOpen} onClose={() => setSearchOpen(false)} />
      <nav aria-label="Main" className="gw-nav">
        {NAV.map(n => <Link key={n.href} href={n.href} aria-current={n.match(pathname) ? 'page' : undefined}>{n.label}</Link>)}
      </nav>

      <span className="gw-right">
        {me ? (
          <>
            {progress && progress.phase === 'during' && (
              <Link href="/trips" className="gw-pill trip"><Icon name="plane" size={15} />Day {progress.day}</Link>
            )}
            {progress && progress.phase === 'before' && progress.daysUntil <= 30 && (
              <Link href="/trips" className="gw-pill trip"><Icon name="plane" size={15} />In {progress.daysUntil} {progress.daysUntil === 1 ? 'day' : 'days'}</Link>
            )}
            <Link href="/rewards" className="gw-pill pts" aria-label={`${me.points.toLocaleString('en-US')} points`}><Icon name="star" size={15} />{me.points.toLocaleString('en-US')}</Link>
            <Link href="/wallet" className="gw-pill wallet" aria-label={`Wallet ${format(me.walletBalance)}`}><Icon name="wallet" size={15} />{format(me.walletBalance).replace(/\.00$/, '')}</Link>
            <button type="button" className="ui-iconbtn sm" aria-label={notes?.unread ? `Notifications, ${notes.unread} new` : 'Notifications'} aria-expanded={pop === 'bell'} onClick={openBell} style={pop === 'bell' ? { background: 'var(--ink)', color: 'var(--card)' } : { background: 'var(--bg)' }}>
              <Icon name="bell" size={19} />{notes?.unread ? <span className="ui-dot" aria-hidden="true" /> : null}
            </button>
            <button type="button" className="gw-acct" aria-label="Account" aria-haspopup="menu" aria-expanded={pop === 'acct'} onClick={() => setPop(p => (p === 'acct' ? null : 'acct'))}>
              <Icon name="list" size={16} /><Avatar name={me.name} src={me.avatarUrl} size={34} />
            </button>
          </>
        ) : (
          <>
            <Link href="/web/for-vendors" className="gw-pill" style={{ fontWeight: 700 }}>For businesses</Link>
            <button type="button" className="ui-iconbtn sm" aria-label="Language and currency" aria-expanded={pop === 'lang'} onClick={() => setPop(p => (p === 'lang' ? null : 'lang'))} style={{ background: 'var(--bg)' }}><Icon name="globe" size={19} /></button>
            <Link href={`/login?next=${encodeURIComponent(pathname)}`} className="gw-pill" style={{ fontWeight: 700 }}>Log in</Link>
            <Button size="md" href={`/login?mode=signup&next=${encodeURIComponent(pathname)}`} style={{ height: 40 }}>Sign up</Button>
          </>
        )}
      </span>

      {pop && typeof document !== 'undefined' && createPortal(<div className="gw-scrim" aria-hidden="true" />, document.body)}

      {pop === 'loc' && (
        <Popover left={112} width={440} label="Choose a town">
          <div style={{ padding: '18px 20px', display: 'flex', flexDirection: 'column', gap: 14 }}>
            <label className="ui-search" style={{ background: 'var(--card)', border: '1px solid var(--line2)', borderRadius: 12, height: 48 }}>
              <Icon name="search" size={17} />
              <input autoFocus value={townQuery} onChange={e => setTownQuery(e.target.value)} placeholder={`Search ${PARISHES.flatMap(p => p.towns).length} towns`} aria-label="Search towns" />
            </label>
            <Button variant="quiet" size="md" icon="navigate" onClick={() => { setLocErr(null); locateMe().then(() => setPop(null)).catch(e => setLocErr((e as Error).message)) }}>Use my location</Button>
            {locErr && <span className="ui-field-error" role="alert">{locErr}</span>}
            {tripTown && !q && (
              <div><span className="ui-eyebrow" style={{ fontSize: 12 }}>Your trip</span>
                <Chips><Chip on={city === tripTown.city} onClick={() => pickTown(tripTown.city)}>{tripTown.name}{trip.stayName ? ` · ${trip.stayName}` : ''}</Chip></Chips>
              </div>
            )}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, maxHeight: 360, overflowY: 'auto' }}>
              {parishes.map(p => (
                <div key={p.id}>
                  <span className="ui-small" style={{ display: 'block', marginBottom: 6 }}>{p.name}</span>
                  <Chips>{p.towns.map(t => <Chip key={t.city} size="sm" on={t.city === city} onClick={() => pickTown(t.city)}>{t.name}</Chip>)}</Chips>
                </div>
              ))}
              {!parishes.length && <span className="ui-small">No town called “{townQuery}”.</span>}
            </div>
          </div>
        </Popover>
      )}

      {pop === 'acct' && me && (
        <Popover right={28} width={300} label="Account">
          <div className="gw-menu" role="menu">
            <div style={{ padding: '16px 18px', display: 'flex', alignItems: 'center', gap: 12, borderBottom: '1px solid var(--bg)' }}>
              <Avatar name={me.name} src={me.avatarUrl} size={44} />
              <span style={{ minWidth: 0 }}><b style={{ display: 'block' }} className="ui-trunc">{me.name}</b><span className="ui-small">{me.level ? `${me.level[0]}${me.level.slice(1).toLowerCase()}` : 'Member'}{me.createdAt ? ` · member since ${new Date(me.createdAt).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' })}` : ''}</span></span>
            </div>
            <MenuLink href="/bookings" icon="ticket" sub={null}>Bookings and tickets</MenuLink>
            <MenuLink href="/trips" icon="plane" sub={progress?.phase === 'during' ? `${town.name} · day ${progress.day}` : null}>Trips</MenuLink>
            <MenuLink href="/saved" icon="bookmark">Saved</MenuLink>
            <MenuLink href="/rewards" icon="star" sub={`${me.points.toLocaleString('en-US')} pts`}>Rewards</MenuLink>
            <MenuLink href="/wallet" icon="wallet" sub={format(me.walletBalance)}>Wallet</MenuLink>
            <MenuLink href="/pay" icon="qr">Scan &amp; Pay</MenuLink>
            <MenuLink href="/notifications" icon="bell" sub={notes?.unread ? `${notes.unread} new` : null}>Notifications</MenuLink>
            <MenuLink href="/profile" icon="users" sub="+300 pts each">Bring your crew</MenuLink>
            <MenuLink href="/profile" icon="settings" sub={`${LANG_NAME[lang]} · ${currency === 'JMD' ? 'J$' : 'US$'}`} sep>Settings</MenuLink>
            <MenuLink href="/safety" icon="shield">Safety</MenuLink>
            {me.role === 'VENDOR' || me.role === 'ADMIN'
              ? <MenuLink href="/biz" icon="marketplace">Switch to business</MenuLink>
              : <MenuLink href="/web/for-vendors" icon="marketplace" sub="Opens For vendors on the website">Add your business</MenuLink>}
            <button type="button" role="menuitem" className="sep" onClick={async () => { setPop(null); await logout(); router.push('/web') }}><Icon name="back" size={18} /><span className="ui-grow">Log out</span></button>
          </div>
        </Popover>
      )}

      {pop === 'bell' && me && (
        <Popover right={80} width={380} label="Notifications">
          <div className="ui-card-h" style={{ borderBottom: '1px solid var(--bg)' }}><b>Notifications</b><Link href="/profile" className="ui-link" style={{ fontSize: 14 }}>Settings</Link></div>
          <div style={{ maxHeight: 420, overflowY: 'auto' }}>
            {!notes && <div style={{ padding: 18 }} className="ui-small">Loading…</div>}
            {notes && !notes.items.length && <div style={{ padding: 18 }} className="ui-small">Nothing yet. Booking updates, crew news and deals near you land here.</div>}
            {notes?.items.slice(0, 8).map(n => (
              <Link key={n.id} href={n.url || '/notifications'} className={cls('ui-row', 'gw-note', !n.readAt && 'new')} style={{ alignItems: 'flex-start' }}>
                <span className={`gw-note-ic ${noteLook(n.type).tone}`} aria-hidden="true"><Icon name={noteLook(n.type).icon} size={19} /></span>
                <span className="ui-row-main"><span className="ui-row-title" style={{ fontSize: 15, whiteSpace: 'normal' }}>{n.title}</span>{n.body && <span className="ui-row-sub" style={{ whiteSpace: 'normal' }}>{n.body}</span>}</span>
                <span className="ui-small" style={{ flex: 'none' }}>{ago(n.createdAt)}</span>
              </Link>
            ))}
          </div>
          <div style={{ padding: 12, borderTop: '1px solid var(--bg)' }}><Button variant="quiet" size="sm" block href="/notifications">See all</Button></div>
        </Popover>
      )}

      {pop === 'lang' && !me && (
        <Popover right={160} width={320} label="Language and currency">
          <div style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <b>Language</b>
            <Chips>{LANGS.map(l => <Chip key={l} size="sm" on={l === lang} onClick={() => setLang(l)}>{LANG_NAME[l]}</Chip>)}</Chips>
            <b style={{ marginTop: 6 }}>Show prices in</b>
            <Segmented label="Currency" value={currency} onChange={setCurrency} options={[{ value: 'USD', label: 'US$' }, { value: 'JMD', label: 'J$' }]} />
            <span className="ui-small">One currency everywhere. US$1 ≈ J${Math.round(currentRate())}.</span>
          </div>
        </Popover>
      )}
    </header>
  )
}

function Popover({ children, left, right, width, label }: { children: ReactNode; left?: number; right?: number; width: number; label: string }) {
  return <div className="gw-pop" role="dialog" aria-label={label} style={{ left, right, width }}>{children}</div>
}

function MenuLink({ href, icon, sub, sep, children }: { href: string; icon: string; sub?: string | null; sep?: boolean; children: ReactNode }) {
  return (
    <Link href={href} role="menuitem" className={cls(sep && 'sep')}>
      <Icon name={icon} size={18} /><span className="ui-grow">{children}</span>{sub && <span className="ui-small">{sub}</span>}
    </Link>
  )
}
