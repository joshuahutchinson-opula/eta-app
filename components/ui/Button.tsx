// components/ui/Button.tsx — the one button. `main` (rum red) is the one
// thing people come to the screen to do; `gold` is Get paid; everything
// else is quieter (quiet grey fill, outline, plain text).
'use client'

import Link from 'next/link'
import type { ReactNode, MouseEvent, ButtonHTMLAttributes } from 'react'
import Icon from '@/lib/icons'

export type ButtonVariant = 'main' | 'gold' | 'quiet' | 'outline' | 'plain' | 'danger' | 'dark'
export type ButtonSize = 'xl' | 'lg' | 'md' | 'sm'

export interface ButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  variant?: ButtonVariant
  size?: ButtonSize
  /** An icon name from lib/icons, or any node. */
  icon?: string | ReactNode
  /** A keyboard shortcut shown on the button (web). */
  kbd?: string
  href?: string
  /** Opens the link in a new tab. */
  external?: boolean
  block?: boolean
  loading?: boolean
  children?: ReactNode
  /** A shorter label shown below 420 px, when the full one won't fit. */
  short?: string
}

export function Kbd({ children }: { children: ReactNode }) {
  return <span className="ui-kbd">{children}</span>
}

export function cls(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(' ')
}

function iconNode(icon: ButtonProps['icon'], size: number) {
  if (!icon) return null
  return typeof icon === 'string' ? <Icon name={icon} size={size} /> : icon
}

export function Button({ variant = 'main', size = 'lg', icon, kbd, href, external, block, loading, children, className, disabled, onClick, type, short, ...rest }: ButtonProps) {
  const c = cls('ui-btn', variant, size !== 'lg' && size, block && 'block', short && 'has-short', className)
  const inner = (
    <>
      {loading ? <span className="ui-spin" aria-hidden="true" /> : iconNode(icon, size === 'sm' ? 16 : 18)}
      {children !== undefined && children !== null && children !== false && <span className="ui-btn-l">{children}</span>}
      {short && <span className="ui-btn-s" aria-hidden="true">{short}</span>}
      {kbd && <Kbd>{kbd}</Kbd>}
    </>
  )
  if (href && !disabled) {
    if (external) return <a className={c} href={href} target="_blank" rel="noopener noreferrer" style={rest.style} aria-label={rest['aria-label']}>{inner}</a>
    return <Link className={c} href={href} style={rest.style} aria-label={rest['aria-label']} onClick={onClick as unknown as (e: MouseEvent<HTMLAnchorElement>) => void}>{inner}</Link>
  }
  return (
    <button type={type ?? 'button'} className={c} disabled={disabled || loading} aria-busy={loading || undefined} onClick={onClick} {...rest}>
      {inner}
    </button>
  )
}

export interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  icon: string | ReactNode
  label: string
  size?: 'md' | 'sm'
  clear?: boolean
  /** A small red dot (unread). */
  dot?: boolean
  href?: string
}

export function IconButton({ icon, label, size = 'md', clear, dot, href, className, type, ...rest }: IconButtonProps) {
  const c = cls('ui-iconbtn', size === 'sm' && 'sm', clear && 'clear', className)
  const inner = <>{iconNode(icon, 19)}{dot && <span className="ui-dot" aria-hidden="true" />}</>
  if (href) return <Link className={c} href={href} aria-label={label} title={label}>{inner}</Link>
  return <button type={type ?? 'button'} className={c} aria-label={label} title={label} {...rest}>{inner}</button>
}
