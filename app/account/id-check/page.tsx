// app/account/id-check/page.tsx — where the ID provider sends people back.
// Until a provider is chosen this is also the fake provider's screen
// (docs/build-notes.md); it finishes the check and shows the result.
'use client'

import { useEffect, useState } from 'react'
import { apiJson } from '@/lib/api-client'

export default function IdCheckPage() {
  const [status, setStatus] = useState<string>('checking')
  useEffect(() => {
    const ref = new URLSearchParams(window.location.search).get('ref')
    if (!ref) { setStatus('rejected'); return }
    apiJson<{ status: string }>('/api/account/id/complete', { body: { ref } }).then(r => setStatus(r.status)).catch(() => setStatus('rejected'))
  }, [])
  const text: Record<string, string> = {
    checking: 'Checking your ID…',
    pending: 'Still checking. This usually takes about a minute; we’ll let you know.',
    verified: 'Done. Your ticket shows a Verified 18+ badge, so the door can skip the ID check.',
    rejected: 'We couldn’t verify that ID. You can try again from Settings → Privacy, or show your ID at the door.',
  }
  return (
    <main style={{ maxWidth: 440, margin: '0 auto', padding: '64px 24px', color: 'var(--label-primary)' }}>
      <h1 style={{ fontSize: 26, fontWeight: 800 }}>ID check</h1>
      <p style={{ fontSize: 15, color: 'var(--label-secondary)', margin: '12px 0 20px' }}>{text[status] ?? text.pending}</p>
      <a className="btn btn-primary" href="/account/privacy">Back to Privacy</a>
    </main>
  )
}
