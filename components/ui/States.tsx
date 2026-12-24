// components/ui/States.tsx — the states every screen handles (experience
// plan, "States Every Screen Handles"): first time, loading, offline, error,
// no permission, paused or in review, and payments switched off.
'use client'

import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import Icon from '@/lib/icons'
import { usePathname } from 'next/navigation'
import { Button, cls } from './Button'

/** Grey blocks in the shape of the content. No spinners for lists. */
export function Skeleton({ h = 16, w = '100%', r, style, className }: { h?: number | string; w?: number | string; r?: number; style?: CSSProperties; className?: string }) {
  return <span className={cls('ui-skel', className)} aria-hidden="true" style={{ display: 'block', height: h, width: w, borderRadius: r, ...style }} />
}

/** A list's loading state: rows of grey blocks. */
export function SkeletonList({ rows = 4, label = 'Loading' }: { rows?: number; label?: string }) {
  return (
    <div className="ui-list" role="status" aria-label={label} aria-busy="true">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="ui-row">
          <Skeleton w={44} h={44} r={22} />
          <span className="ui-row-main" style={{ gap: 6 }}><Skeleton h={14} w="55%" /><Skeleton h={12} w="35%" /></span>
          <Skeleton w={64} h={26} r={8} />
        </div>
      ))}
    </div>
  )
}

/** First time, nothing yet: a short line on what goes here and one button to start. */
export function EmptyState({ icon = 'sparkle', title, text, action, compact }: { icon?: string; title: ReactNode; text?: ReactNode; action?: ReactNode; compact?: boolean }) {
  return (
    <div className="ui-empty" style={compact ? { padding: '20px 16px' } : undefined}>
      <span className="ui-empty-icon" aria-hidden="true"><Icon name={icon} size={24} /></span>
      <h3 className="ui-t3" style={{ fontWeight: 700 }}>{title}</h3>
      {text && <p className="ui-sub" style={{ maxWidth: 380 }}>{text}</p>}
      {action}
    </div>
  )
}

/** What went wrong in plain words, what to do, and Try again. */
export function ErrorBox({ title = 'That didn’t load', text = 'Check your signal and try again. Nothing was changed.', onRetry }: { title?: ReactNode; text?: ReactNode; onRetry?: () => void }) {
  return (
    <div className="ui-empty" role="alert">
      <span className="ui-empty-icon" style={{ background: 'var(--bad-tint)', color: 'var(--bad-ink)' }} aria-hidden="true"><Icon name="flag" size={24} /></span>
      <h3 className="ui-t3" style={{ fontWeight: 700 }}>{title}</h3>
      <p className="ui-sub" style={{ maxWidth: 380 }}>{text}</p>
      {onRetry && <Button variant="outline" size="md" icon="shuffle" onClick={onRetry}>Try again</Button>}
    </div>
  )
}

export function Banner({ tone = 'gold', icon, children, action }: { tone?: 'gold' | 'bad' | 'ok' | 'info'; icon?: string; children: ReactNode; action?: ReactNode }) {
  return (
    <div className={cls('ui-banner', tone)} role={tone === 'bad' ? 'alert' : 'status'}>
      {icon && <Icon name={icon} size={18} />}
      <span className="ui-grow">{children}</span>
      {action}
    </div>
  )
}

export function useOnline() {
  const [online, setOnline] = useState(true)
  useEffect(() => {
    const set = () => setOnline(navigator.onLine)
    set()
    window.addEventListener('online', set)
    window.addEventListener('offline', set)
    return () => { window.removeEventListener('online', set); window.removeEventListener('offline', set) }
  }, [])
  return online
}

/** The thin offline bar. Pass what the screen still shows from this phone. */
export function OfflineBar({ text = 'Offline · showing what was saved on this device' }: { text?: string }) {
  const online = useOnline()
  if (online) return null
  return <div className="ui-offline" role="status">{text}</div>
}

/** No permission: the section is hidden for that role; a shared link to it shows this. */
export function NoAccess({ text = 'Ask the owner for access.' }: { text?: string }) {
  return <EmptyState icon="lock" title="You don’t have access to this" text={text} />
}

/** A members page opened while signed out (web): sign up or log in, and come straight back. */
export function SignedOutCard({ icon, title, text = 'Sign in to see it. You come straight back here.' }: { icon: string; title: string; text?: string }) {
  const next = encodeURIComponent(usePathname() ?? '/')
  return (
    <div className="sy-card sy-inline">
      <span className="sy-icon gold" aria-hidden="true"><Icon name={icon} size={26} /></span>
      <h2 className="sy-title">{title}</h2>
      <p className="sy-text">{text}</p>
      <div className="sy-actions">
        <Button size="lg" href={`/login?mode=signup&next=${next}`}>Sign up</Button>
        <Button variant="quiet" size="lg" href={`/login?next=${next}`}>Log in</Button>
      </div>
    </div>
  )
}

/** Payments switched off (PAYMENTS_LIVE): Get paid and Make a bill say so; bookings and free tickets still work. */
export function PaymentsSoon({ what = 'Getting paid' }: { what?: string }) {
  return <EmptyState icon="card" title="Payments start soon" text={`${what} opens when ETA payments go live. Bookings and free tickets work now.`} />
}
