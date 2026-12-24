// components/ui/Field.tsx — labelled inputs, the segmented control and the
// on/off toggle.
'use client'

import { useId, type ReactNode, type InputHTMLAttributes, type TextareaHTMLAttributes, type SelectHTMLAttributes } from 'react'
import Icon from '@/lib/icons'
import { cls } from './Button'

interface FieldShell { label?: ReactNode; hint?: ReactNode; error?: ReactNode | null; className?: string }

function Shell({ id, label, hint, error, className, children }: FieldShell & { id: string; children: ReactNode }) {
  return (
    <div className={cls('ui-field', className)}>
      {label && <label className="ui-field-label" htmlFor={id}>{label}</label>}
      {children}
      {error ? <span className="ui-field-error" id={`${id}-err`} role="alert">{error}</span> : hint ? <span className="ui-field-hint" id={`${id}-hint`}>{hint}</span> : null}
    </div>
  )
}

export function Field({ label, hint, error, className, id, ...input }: FieldShell & InputHTMLAttributes<HTMLInputElement>) {
  const auto = useId()
  const fid = id ?? auto
  return (
    <Shell id={fid} label={label} hint={hint} error={error} className={className}>
      <input id={fid} className="ui-input" aria-invalid={error ? true : undefined} aria-describedby={error ? `${fid}-err` : hint ? `${fid}-hint` : undefined} {...input} />
    </Shell>
  )
}

export function TextArea({ label, hint, error, className, id, ...input }: FieldShell & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const auto = useId()
  const fid = id ?? auto
  return (
    <Shell id={fid} label={label} hint={hint} error={error} className={className}>
      <textarea id={fid} className="ui-input" aria-invalid={error ? true : undefined} {...input} />
    </Shell>
  )
}

export function Select({ label, hint, error, className, id, children, ...input }: FieldShell & SelectHTMLAttributes<HTMLSelectElement>) {
  const auto = useId()
  const fid = id ?? auto
  return (
    <Shell id={fid} label={label} hint={hint} error={error} className={className}>
      <select id={fid} className="ui-input" aria-invalid={error ? true : undefined} {...input}>{children}</select>
    </Shell>
  )
}

/** The grey pill search box (web top bars). Pass href to make it a link to the search page. */
export function SearchField({ value, onChange, placeholder = 'Search', kbd = '/', className, autoFocus, onKeyDown, label }: {
  value?: string; onChange?: (v: string) => void; placeholder?: string; kbd?: string | null; className?: string; autoFocus?: boolean
  onKeyDown?: (e: React.KeyboardEvent<HTMLInputElement>) => void; label?: string
}) {
  return (
    <label className={cls('ui-search', className)}>
      <Icon name="search" size={17} />
      <input type="search" value={value} onChange={e => onChange?.(e.target.value)} placeholder={placeholder} autoFocus={autoFocus} onKeyDown={onKeyDown} aria-label={label ?? placeholder} />
      {kbd && <span className="ui-kbd" aria-hidden="true">{kbd}</span>}
    </label>
  )
}

export interface SegOption<T extends string> { value: T; label: ReactNode }

export function Segmented<T extends string>({ options, value, onChange, label, size = 'md', className }: {
  options: Array<SegOption<T>>; value: T; onChange: (v: T) => void; label: string; size?: 'md' | 'lg'; className?: string
}) {
  return (
    <div className={cls('ui-seg', size === 'lg' && 'lg', className)} role="group" aria-label={label}>
      {options.map(o => (
        <button key={o.value} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)}>{o.label}</button>
      ))}
    </div>
  )
}

export function Toggle({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return <button type="button" role="switch" className="ui-toggle" aria-checked={checked} aria-label={label} disabled={disabled} onClick={() => onChange(!checked)} />
}

/** A row with a label on the left and a toggle on the right (settings). */
export function ToggleRow({ title, sub, checked, onChange, disabled }: { title: ReactNode; sub?: ReactNode; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <div className="ui-row">
      <span className="ui-row-main"><span className="ui-row-title">{title}</span>{sub && <span className="ui-row-sub">{sub}</span>}</span>
      <Toggle checked={checked} onChange={onChange} label={typeof title === 'string' ? title : 'Switch'} disabled={disabled} />
    </div>
  )
}
