// components/LoginPrompt.tsx — the signed-out state for screens that only
// make sense with an account: Sign Up and Log In, back to this screen after.
'use client'

import Link from 'next/link'
import Icon from '@/lib/icons'
import { useLang } from '@/lib/i18n-client'
import type { DictKey } from '@/lib/i18n'

export default function LoginPrompt({ next, title = 'm.rewards.loginTitle', body = 'm.rewards.loginBody', icon = 'gift' }: { next: string; title?: DictKey; body?: DictKey; icon?: string }) {
  const { t } = useLang()
  const q = `?next=${encodeURIComponent(next)}`
  return (
    <div className="empty-state" style={{ minHeight: '60vh' }}>
      <Icon name={icon} size={32} style={{ color: 'var(--label-tertiary)' }} />
      <p style={{ fontSize: '17px', fontWeight: 600, color: 'var(--label-primary)' }}>{t(title)}</p>
      <p style={{ fontSize: '15px', color: 'var(--label-secondary)' }}>{t(body)}</p>
      <div style={{ display: 'flex', gap: '10px', marginTop: '8px', width: '100%', maxWidth: '360px' }}>
        <Link href={`/register${q}`} className="btn btn-primary" style={{ flex: 1, textDecoration: 'none' }}>{t('m.signUp')}</Link>
        <Link href={`/login${q}`} className="btn btn-secondary" style={{ flex: 1, textDecoration: 'none' }}>{t('m.logIn')}</Link>
      </div>
    </div>
  )
}
