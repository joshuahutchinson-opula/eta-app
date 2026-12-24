// components/ui/Card.tsx — white cards on the grey background, list rows
// inside them, and the round avatar used in rows.
'use client'

import Link from 'next/link'
import type { CSSProperties, ReactNode } from 'react'
import Icon from '@/lib/icons'
import { cls } from './Button'

export interface CardProps {
  children: ReactNode
  pad?: boolean | 'lg'
  lift?: boolean
  line?: boolean
  gold?: boolean
  href?: string
  onClick?: () => void
  className?: string
  style?: CSSProperties
  as?: 'div' | 'section' | 'article' | 'aside'
  label?: string
}

export function Card({ children, pad, lift, line, gold, href, onClick, className, style, as = 'div', label }: CardProps) {
  const c = cls('ui-card', pad === 'lg' ? 'pad-lg' : pad && 'pad', lift && 'lift', line && 'line', gold && 'gold', (href || onClick) && 'link', className)
  if (href) return <Link href={href} className={c} style={style} aria-label={label}>{children}</Link>
  if (onClick) return <button type="button" onClick={onClick} className={c} style={{ border: 0, textAlign: 'left', font: 'inherit', width: '100%', ...style }} aria-label={label}>{children}</button>
  const Tag = as
  return <Tag className={c} style={style} aria-label={label}>{children}</Tag>
}

/** A card's heading line: title on the left, an action (link or button) on the right. */
export function CardHeader({ title, sub, action, level = 2 }: { title: ReactNode; sub?: ReactNode; action?: ReactNode; level?: 2 | 3 }) {
  const H = level === 2 ? 'h2' : 'h3'
  return (
    <div className="ui-card-h">
      <div style={{ minWidth: 0 }}>
        <H className="ui-clamp2" style={{ margin: 0, fontSize: 'var(--t17)', lineHeight: 'var(--l17)', fontWeight: 800 }}>{title}</H>
        {sub && <div className="ui-small ui-line" title={typeof sub === 'string' ? sub : undefined}>{sub}</div>}
      </div>
      {action}
    </div>
  )
}

export function List({ children, line, lift, className, label, style }: { children: ReactNode; line?: boolean; lift?: boolean; className?: string; label?: string; style?: CSSProperties }) {
  return <div className={cls('ui-list', line && 'line', lift && 'lift', className)} role={label ? 'list' : undefined} aria-label={label} style={style}>{children}</div>
}

export interface ListRowProps {
  title: ReactNode
  sub?: ReactNode
  /** A time shown in a fixed column on the left (bookings). */
  time?: ReactNode
  lead?: ReactNode
  trail?: ReactNode
  /** Shows a › on the right when the row opens something. */
  chevron?: boolean
  href?: string
  onClick?: () => void
  selected?: boolean
  className?: string
  label?: string
}

export function ListRow({ title, sub, time, lead, trail, chevron, href, onClick, selected, className, label }: ListRowProps) {
  const c = cls('ui-row', selected && 'sel', className)
  const inner = (
    <>
      {time !== undefined && <span className="ui-row-time">{time}</span>}
      {lead && <span className="ui-row-lead">{lead}</span>}
      <span className="ui-row-main">
        <span className="ui-row-title">{title}</span>
        {sub && <span className="ui-row-sub" title={typeof sub === 'string' ? sub : undefined}>{sub}</span>}
      </span>
      {(trail || chevron) && <span className="ui-row-trail">{trail}{chevron && <Icon name="chevronRight" size={18} />}</span>}
    </>
  )
  if (href) return <Link href={href} className={c} aria-label={label} aria-current={selected ? 'true' : undefined}>{inner}</Link>
  if (onClick) return <button type="button" onClick={onClick} className={c} aria-label={label} aria-pressed={selected}>{inner}</button>
  return <div className={c} role="listitem" aria-label={label}>{inner}</div>
}

const AVATAR_COLOURS = ['#B82010', '#8A3B12', '#1B6B32', '#7A5200', '#3A3A3C', '#0A5C8A']

export function initials(name: string) {
  const parts = name.replace(/[^\p{L}\s.'-]/gu, ' ').trim().split(/\s+/).filter(Boolean)
  return ((parts[0]?.[0] ?? '?') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase()
}

export function Avatar({ name, src, size = 40 }: { name: string; src?: string | null; size?: number }) {
  const colour = AVATAR_COLOURS[name.split("").reduce((n, ch) => n + ch.charCodeAt(0), 0) % AVATAR_COLOURS.length]
  return (
    <span className="ui-avatar" style={{ width: size, height: size, fontSize: Math.round(size * 0.36), background: src ? 'var(--fill)' : colour }} aria-hidden="true">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {src ? <img src={src} alt="" /> : initials(name)}
    </span>
  )
}
