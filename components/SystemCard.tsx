// components/SystemCard.tsx — the web (900 px and wider) layout of the small
// system pages: email confirmed, "this wasn't me", your data is ready, page
// not found. One card in the middle: a tinted icon (or a big code like 404),
// a title, a line of text and the buttons. Phones keep each page's own layout.
'use client'

import type { ReactNode } from 'react'
import Icon from '@/lib/icons'
import { Skeleton } from '@/components/ui'

export type SystemTone = 'ok' | 'bad' | 'gold' | 'rum' | 'grey'

export function SystemCard({ icon, tone = 'grey', code, title, text, children, status }: {
  icon?: string; tone?: SystemTone; code?: string; title: ReactNode; text?: ReactNode; children?: ReactNode; status?: boolean
}) {
  return (
    <main className="sy-web">
      <article className="sy-card" role={status ? 'status' : undefined}>
        {code ? <p className="sy-code">{code}</p> : icon ? <span className={`sy-icon ${tone}`} aria-hidden="true"><Icon name={icon} size={26} /></span> : null}
        <h1 className="sy-title">{title}</h1>
        {text && <p className="sy-text">{text}</p>}
        {children && <div className="sy-actions">{children}</div>}
      </article>
    </main>
  )
}

export function SystemSkeleton() {
  return (
    <main className="sy-web">
      <article className="sy-card" aria-busy="true">
        <Skeleton h={60} w={60} r={30} />
        <Skeleton h={26} w="70%" />
        <Skeleton h={16} />
        <Skeleton h={52} r={14} />
      </article>
    </main>
  )
}
