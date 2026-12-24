// components/ui/SearchOverlay.tsx — search on the web (900 px and wider),
// opened from the top bar or with "/" (docs/mockups/redesign/GuestWebSearch
// .dc.html). Results come grouped as you type: places, on menus,
// experiences, events, photo spots, stays. Up and down move, Enter opens,
// Esc closes; "See all" goes to the full /search page.
'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { createPortal } from 'react-dom'
import Icon from '@/lib/icons'
import Img from '@/components/Img'
import { Chip, Chips } from './Chip'
import { useRegion } from '@/components/RegionProvider'
import { useLabels } from '@/lib/labels'
import { useEventFormat } from '@/lib/events'

interface Results {
  vendors: Array<{ id: string; name: string; category: string; neighborhood: string; images: string[]; menuMatch: string | null }>
  experiences: Array<{ id: string; name: string; tagline: string; imageUrl: string }>
  events: Array<{ id: string; title: string; venueName: string; startAt: string; imageUrl: string | null }>
  photoSpots: Array<{ id: string; name: string; bestTime: string; officialPhoto: string }>
  stays: Array<{ id: string; name: string; priceRange: string; image: string | null }>
}
interface Item { key: string; href: string; title: string; sub: string; image: string | null }

function Mark({ text, q }: { text: string; q: string }) {
  if (!q) return <>{text}</>
  const i = text.toLowerCase().indexOf(q.toLowerCase())
  if (i === -1) return <>{text}</>
  return <>{text.slice(0, i)}<mark>{text.slice(i, i + q.length)}</mark>{text.slice(i + q.length)}</>
}

export default function SearchOverlay({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter()
  const { city, town } = useRegion()
  const labels = useLabels()
  const { when } = useEventFormat()
  const [q, setQ] = useState('')
  const [res, setRes] = useState<Results | null>(null)
  const [busy, setBusy] = useState(false)
  const [at, setAt] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)

  useEffect(() => { if (open) { setAt(0); setTimeout(() => input.current?.focus(), 0) } }, [open])
  useEffect(() => {
    const query = q.trim()
    if (!open || query.length < 2) { setRes(null); return }
    setBusy(true)
    const id = setTimeout(() => {
      fetch(`/api/search?q=${encodeURIComponent(query)}&city=${city}`).then(r => (r.ok ? r.json() : null)).then(d => { setRes(d); setAt(0) }).catch(() => setRes(null)).finally(() => setBusy(false))
    }, 180)
    return () => clearTimeout(id)
  }, [q, city, open])

  const groups = useMemo(() => {
    if (!res) return [] as Array<{ title: string; items: Item[] }>
    const places = res.vendors.filter(v => !v.menuMatch)
    const menus = res.vendors.filter(v => v.menuMatch)
    return [
      { title: 'Places', items: places.slice(0, 4).map(v => ({ key: `v${v.id}`, href: `/vendor/${v.id}`, title: v.name, sub: [labels.category(v.category), v.neighborhood].filter(Boolean).join(' · '), image: v.images[0] ?? null })) },
      { title: 'On menus', items: menus.slice(0, 3).map(v => ({ key: `m${v.id}`, href: `/vendor/${v.id}`, title: v.menuMatch!, sub: v.name, image: v.images[0] ?? null })) },
      { title: 'Experiences', items: res.experiences.slice(0, 3).map(e => ({ key: `x${e.id}`, href: `/experiences/${e.id}`, title: e.name, sub: e.tagline, image: e.imageUrl })) },
      { title: 'Events', items: res.events.slice(0, 3).map(e => ({ key: `e${e.id}`, href: `/events/${e.id}`, title: e.title, sub: `${when(e.startAt)} · ${e.venueName}`, image: e.imageUrl })) },
      { title: 'Photo spots', items: res.photoSpots.slice(0, 3).map(s => ({ key: `p${s.id}`, href: `/photospot/${s.id}`, title: s.name, sub: `Best time · ${s.bestTime}`, image: s.officialPhoto })) },
      { title: 'Stays', items: res.stays.slice(0, 3).map(s => ({ key: `s${s.id}`, href: `/accommodations/${s.id}`, title: s.name, sub: s.priceRange, image: s.image })) }
    ].filter(g => g.items.length)
  }, [res, labels, when])
  const flat = groups.flatMap(g => g.items)
  const total = res ? res.vendors.length + res.experiences.length + res.events.length + res.photoSpots.length + res.stays.length : 0
  const all = `/search?q=${encodeURIComponent(q.trim())}`

  const [recent, setRecent] = useState<string[]>([])
  useEffect(() => { if (open) setRecent(readRecent()) }, [open])
  const go = (href: string) => {
    const query = q.trim()
    if (query.length >= 2) saveRecent(query)
    onClose(); setQ(''); router.push(href)
  }
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); onClose() }
    else if (e.key === 'ArrowDown') { e.preventDefault(); setAt(i => Math.min(flat.length, i + 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setAt(i => Math.max(0, i - 1)) }
    else if (e.key === 'Enter') { e.preventDefault(); const it = flat[at]; if (it) go(it.href); else if (q.trim()) go(all) }
  }
  useEffect(() => { list.current?.querySelector('[data-on="true"]')?.scrollIntoView({ block: 'nearest' }) }, [at])

  if (!open || typeof document === 'undefined') return null
  let n = -1
  return createPortal(
    <div className="so-back" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="so" role="dialog" aria-modal="true" aria-label="Search" onKeyDown={onKey}>
        <label className="so-field">
          <Icon name="search" size={18} />
          <input ref={input} value={q} onChange={e => setQ(e.target.value)} placeholder="Places, dishes, experiences, events" aria-label="Search"
            role="combobox" aria-expanded={flat.length > 0} aria-controls="so-list" aria-activedescendant={flat[at] ? `so-${flat[at].key}` : undefined} />
          <span className="ui-small">in {town.name}</span>
        </label>
        <div className="so-list" id="so-list" role="listbox" ref={list}>
          {q.trim().length < 2 ? (
            <div className="so-start">
              <p className="so-gt">Jump to</p>
              <Chips>{JUMP.map(j => <Chip key={j.label} size="sm" onClick={() => (j.q ? setQ(j.q) : go(j.href!))}>{j.label}</Chip>)}</Chips>
              {recent.length > 0 && (
                <>
                  <p className="so-gt">Recent</p>
                  {recent.map(r => (
                    <button key={r} type="button" className="so-recent" onClick={() => setQ(r)}>
                      <Icon name="clock" size={16} /><span className="ui-grow">{r}</span><Icon name="chevronRight" size={14} />
                    </button>
                  ))}
                </>
              )}
              <p className="so-hint">Type to search places, dishes on menus, experiences, events, photo spots and stays in {town.name}. <span className="ui-kbd">↑</span> <span className="ui-kbd">↓</span> to move, <span className="ui-kbd">Enter</span> to open, <span className="ui-kbd">Esc</span> to close.</p>
            </div>
          )
            : busy && !res ? <p className="so-hint">Searching…</p>
            : flat.length === 0 ? <p className="so-hint">Nothing for “{q.trim()}” in {town.name}. Try another word.</p>
            : groups.map(g => (
              <div key={g.title} className="so-group" role="group" aria-label={g.title}>
                <p className="so-gt">{g.title}</p>
                {g.items.map(it => {
                  n += 1
                  const on = n === at
                  const idx = n
                  return (
                    <button key={it.key} id={`so-${it.key}`} type="button" role="option" aria-selected={on} data-on={on} className="so-row" onMouseEnter={() => setAt(idx)} onClick={() => go(it.href)}>
                      <span className="so-img">{it.image ? <Img src={it.image} alt="" width={96} height={96} sizes="48px" /> : <Icon name="search" size={16} />}</span>
                      <span className="so-t"><b><Mark text={it.title} q={q.trim()} /></b><small>{it.sub}</small></span>
                      <Icon name="chevronRight" size={14} />
                    </button>
                  )
                })}
              </div>
            ))}
        </div>
        {total > 0 && <button type="button" className={`so-all${at === flat.length ? ' on' : ''}`} onClick={() => go(all)}>See all {total} results for “{q.trim()}”</button>}
      </div>
    </div>,
    document.body
  )
}

// Before typing: quick jumps, and the last searches made in this browser.
const JUMP: Array<{ label: string; q?: string; href?: string }> = [
  { label: 'Jerk', q: 'jerk' },
  { label: 'Beach bars', q: 'beach bar' },
  { label: 'Tonight', href: '/events' },
  { label: 'Photo spots', href: '/photospot' },
  { label: 'Stays', href: '/accommodations' },
  { label: 'Tours', href: '/experiences' }
]
const RECENT_KEY = 'eta_recent_searches'
function readRecent(): string[] {
  try { const v = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]'); return Array.isArray(v) ? v.filter(x => typeof x === 'string').slice(0, 3) : [] } catch { return [] }
}
function saveRecent(query: string) {
  try { localStorage.setItem(RECENT_KEY, JSON.stringify([query, ...readRecent().filter(x => x.toLowerCase() !== query.toLowerCase())].slice(0, 3))) } catch {}
}
