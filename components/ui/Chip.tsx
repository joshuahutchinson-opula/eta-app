// components/ui/Chip.tsx — filter and choice chips, and the status tag.
// A status is always a word ("Paid", "J$2,000 due"), never only a colour.
'use client'

import Link from 'next/link'
import type { ReactNode } from 'react'
import Icon from '@/lib/icons'
import { cls } from './Button'

export interface ChipProps {
  children: ReactNode
  on?: boolean
  onClick?: () => void
  href?: string
  icon?: string | ReactNode
  count?: number | string
  size?: 'md' | 'sm'
  className?: string
  /** Chips that act as a single choice set aria-pressed; links don't. */
  label?: string
  /** A choice that can't be picked right now (sold out, already passed). */
  disabled?: boolean
}

export function Chip({ children, on, onClick, href, icon, count, size = 'md', className, label, disabled }: ChipProps) {
  const c = cls('ui-chip', on && 'on', size === 'sm' && 'sm', className)
  const inner = (
    <>
      {icon && (typeof icon === 'string' ? <Icon name={icon} size={size === 'sm' ? 14 : 16} /> : icon)}
      <span className="ui-btn-l">{children}</span>
      {count !== undefined && <span className="ui-count">{count}</span>}
    </>
  )
  if (href) return <Link className={c} href={href} aria-current={on ? 'page' : undefined} aria-label={label}>{inner}</Link>
  return <button type="button" className={c} aria-pressed={on ?? false} onClick={onClick} aria-label={label} disabled={disabled}>{inner}</button>
}

export function Chips({ children, scroll, className, label }: { children: ReactNode; scroll?: boolean; className?: string; label?: string }) {
  return <div className={cls('ui-chips', scroll && 'scroll', className)} role={label ? 'group' : undefined} aria-label={label}>{children}</div>
}

export type Tone = 'ok' | 'due' | 'here' | 'req' | 'bad' | 'dark'

export function StatusTag({ tone = 'here', children, href, icon, className }: { tone?: Tone; children: ReactNode; href?: string; icon?: string; className?: string }) {
  const c = cls('ui-tag', tone, className)
  const inner = <>{icon && <Icon name={icon} size={13} />}{children}</>
  if (href) return <Link className={c} href={href}>{inner}</Link>
  return <span className={c}>{inner}</span>
}
