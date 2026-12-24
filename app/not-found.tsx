// app/not-found.tsx
'use client'

import Link from 'next/link'
import Icon from '@/lib/icons'
import { usePatois } from '@/lib/i18n-client'
import { useLang } from '@/lib/i18n-client'
import { SystemCard } from '@/components/SystemCard'
import { Button, useWide } from '@/components/ui'

export default function NotFound() {
  const { t } = useLang()
  const patois = usePatois()
  const wide = useWide()
  if (wide) return (
    <SystemCard code="404" title="This page took a wrong turn" text={t('m.notFound.body')}>
      <Button variant="main" size="lg" href="/">Home</Button>
      <Button variant="quiet" size="lg" href="/search">Search</Button>
    </SystemCard>
  )
  return (
    <main style={{ minHeight: '100dvh', background: 'var(--system-bg)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}>
      <div className="empty-state">
        <Icon name="compass" size={40} style={{ color: 'var(--label-tertiary)' }} />
        <p style={{ fontSize: '20px', fontWeight: 700, color: 'var(--label-primary)' }}>{patois.emptySearch}</p>
        <p>{t('m.notFound.body')}</p>
        <Link href="/" className="btn btn-primary" style={{ marginTop: '8px', textDecoration: 'none' }}>
          {patois.ctaPrimary} to Home
        </Link>
      </div>
    </main>
  )
}
