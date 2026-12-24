// components/ui/Data.tsx — numbers people read from arm's length: the stat
// tile, the simple bar chart, progress steps and the meter.
'use client'

import type { ReactNode } from 'react'
import { cls } from './Button'

export function StatTile({ label, value, sub, delta, lift, icon, className }: {
  label: ReactNode; value: ReactNode; sub?: ReactNode
  /** A change, e.g. "+18%". Positive reads green, negative red; the sign is always written. */
  delta?: string; lift?: boolean; icon?: ReactNode; className?: string
}) {
  const dir = delta ? (delta.trim().startsWith('-') || delta.trim().startsWith('−') ? 'down' : 'up') : null
  return (
    <div className={cls('ui-stat', lift && 'lift', className)}>
      <span className="ui-small ui-line" title={typeof label === 'string' ? label : undefined}>{label}</span>
      <div className="ui-stat-v">{value}{icon}</div>
      {(sub || delta) && <span className="ui-small">{sub}{sub && delta ? ' · ' : ''}{delta && <span className={cls('ui-stat-d', dir)}>{delta}</span>}</span>}
    </div>
  )
}

export interface Bar { label: string; value: number; /** Read out and shown on hover, e.g. "J$4,500". */ text?: string; ghost?: boolean; now?: boolean }

/** Plain bars with a label under each. Every bar has a title with its value, so nothing depends on colour. */
export function BarChart({ bars, height = 160, label, className }: { bars: Bar[]; height?: number; label: string; className?: string }) {
  const max = Math.max(1, ...bars.map(b => b.value))
  return (
    <div className={cls('ui-bars', className)} style={{ height }} role="img" aria-label={`${label}: ${bars.map(b => `${b.label} ${b.text ?? b.value}`).join(', ')}`}>
      {bars.map((b, i) => (
        <div key={`${b.label}-${i}`} className="ui-bar" title={`${b.label}: ${b.text ?? b.value}`}>
          <i className={cls(b.ghost && 'ghost', b.now && 'now')} style={{ height: `${Math.max(2, (b.value / max) * 100)}%` }} />
          <span>{b.label}</span>
        </div>
      ))}
    </div>
  )
}

/** Step progress (joining): one bar per step, gold up to the current one. */
export function Steps({ total, at, label }: { total: number; at: number; label?: string }) {
  return (
    <div className="ui-prog" role="progressbar" aria-valuemin={1} aria-valuemax={total} aria-valuenow={at} aria-label={label ?? `Step ${at} of ${total}`}>
      {Array.from({ length: total }, (_, i) => <i key={i} className={i < at ? 'on' : undefined} />)}
    </div>
  )
}

export function Meter({ value, max = 1, label, colour }: { value: number; max?: number; label: string; colour?: string }) {
  const pct = Math.max(0, Math.min(100, (value / (max || 1)) * 100))
  return (
    <div className="ui-meter" role="meter" aria-valuemin={0} aria-valuemax={max} aria-valuenow={value} aria-label={label}>
      <i style={{ width: `${pct}%`, background: colour }} />
    </div>
  )
}
