// components/ui/HandoffCard.tsx — the QR hand-off card. Phone-only jobs
// (Scan & Pay, live ticket QRs, check-ins, Explore mode, posting stories,
// "I feel unsafe") show this on a big screen instead of a dead end: a QR that
// opens the same page on the phone, and "Send to my phone".
'use client'

import { useEffect, useState, type ReactNode } from 'react'
import QRCode from '@/components/QRCode'
import { apiJson } from '@/lib/api-client'
import { getCurrentUser } from '@/lib/auth-client'
import type { HandoffJob } from '@/lib/handoff'
import { Button, cls } from './Button'

export interface HandoffCardProps {
  job: HandoffJob
  /** The page to open on the phone; defaults to this page. */
  path?: string
  title?: ReactNode
  text?: ReactNode
  /** A second, quieter action (e.g. "Top up here first"). */
  extra?: ReactNode
  /** Stacked and centred (a side column) instead of QR beside text. */
  stacked?: boolean
  className?: string
}

export function HandoffCard({ job, path, title = 'Not on your phone yet?', text, extra, stacked, className }: HandoffCardProps) {
  const [href, setHref] = useState<string | null>(null)
  const [state, setState] = useState<'idle' | 'sending' | 'push' | 'email' | 'error' | 'signin'>('idle')
  const [name, setName] = useState<string | null>(null)

  useEffect(() => {
    const p = path ?? window.location.pathname + window.location.search
    setHref(new URL(p, window.location.origin).toString())
    setName(getCurrentUser()?.name?.split(' ')[0] ?? null)
  }, [path])

  const sendIt = async () => {
    if (!getCurrentUser()) { setState('signin'); return }
    setState('sending')
    try {
      const p = path ?? window.location.pathname + window.location.search
      const r = await apiJson<{ via: 'push' | 'email' }>('/api/handoff', { method: 'POST', body: { job, path: p } })
      setState(r.via)
    } catch { setState('error') }
  }

  const caption = text ?? `Scan with your phone camera to open ETA${name ? `, signed in as ${name}` : ''}.`
  const result = state === 'push' ? 'Sent. Check your phone.'
    : state === 'email' ? 'Sent to your email. Open it on your phone.'
    : state === 'error' ? 'That didn’t send. Scan the code instead.'
    : state === 'signin' ? 'Log in first, or scan the code.' : null

  return (
    <div className={cls('ui-card lift', stacked ? 'ui-stack' : 'ui-handoff', className)} style={stacked ? { padding: 30, alignItems: 'center', textAlign: 'center', gap: 14 } : undefined}>
      {stacked && <b style={{ fontSize: 20 }}>{title}</b>}
      <div className="ui-handoff-qr">{href ? <QRCode value={href} size={stacked ? 220 : 168} label="QR code that opens this page on your phone" /> : <div style={{ width: stacked ? 220 : 168, height: stacked ? 220 : 168 }} />}</div>
      <div className="ui-handoff-body" style={stacked ? { alignItems: 'center' } : undefined}>
        {!stacked && <b style={{ fontSize: 20 }}>{title}</b>}
        <span className="ui-small" style={{ fontSize: 14 }}>{caption}</span>
        <div className="ui-hstack" style={{ flexWrap: 'wrap', marginTop: 4, justifyContent: stacked ? 'center' : undefined }}>
          <Button size="md" icon="send" onClick={sendIt} loading={state === 'sending'}>Send to my phone</Button>
          {extra}
        </div>
        <span role="status" aria-live="polite" className="ui-small" style={{ fontWeight: 600, color: state === 'error' ? 'var(--bad-ink)' : 'var(--ok-ink)', minHeight: 18 }}>{result}</span>
      </div>
    </div>
  )
}
