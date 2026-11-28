// components/ComingSoon.tsx — the short note under a button that's visible
// but switched off until its feature launches (lib/flags-client.ts).
'use client'

import Icon from '@/lib/icons'
import { useLang } from '@/lib/i18n-client'
import type { DictKey } from '@/lib/i18n'

export default function ComingSoon({ k = 'm.soon', style }: { k?: DictKey; style?: React.CSSProperties }) {
  const { t } = useLang()
  return (
    <p role="note" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', fontSize: '13px', fontWeight: 600, color: 'var(--label-secondary)', margin: '6px 0 0', ...style }}>
      <Icon name="clock" size={13} /> {t(k)}
    </p>
  )
}
