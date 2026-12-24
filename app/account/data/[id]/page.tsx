// app/account/data/[id]/page.tsx — the link in the "Your ETA data is ready" email.
'use client'

import { useEffect, useState } from 'react'
import { authHeaders } from '@/lib/api-client'
import { getCurrentUser } from '@/lib/auth-client'
import { SystemCard } from '@/components/SystemCard'
import { Button, useWide } from '@/components/ui'

export default function DataDownloadPage({ params }: { params: { id: string } }) {
  const [state, setState] = useState<'ready' | 'login' | 'gone'>('ready')
  const wide = useWide()
  useEffect(() => { if (!getCurrentUser()) setState('login') }, [])
  const download = async () => {
    const r = await fetch(`/api/account/data/${params.id}`, { headers: authHeaders() })
    if (!r.ok) { setState('gone'); return }
    const url = URL.createObjectURL(await r.blob())
    const a = document.createElement('a')
    a.href = url
    a.download = 'eta-data.json'
    a.click()
    URL.revokeObjectURL(url)
  }
  if (wide) {
    if (state === 'login') return (
      <SystemCard icon="lock" tone="gold" title="Your ETA data is ready" text="Sign in to download it. You come straight back here.">
        <Button variant="main" size="lg" href={`/login?next=/account/data/${params.id}`}>Sign in</Button>
      </SystemCard>
    )
    if (state === 'gone') return (
      <SystemCard status icon="clock" tone="grey" title="This link has expired" text="Ask for a new copy in Settings → Privacy.">
        <Button variant="main" size="lg" href="/account/privacy">Privacy settings</Button>
      </SystemCard>
    )
    return (
      <SystemCard icon="lock" tone="gold" title="Your ETA data is ready" text="One file with your trips, payments, points and reviews.">
        <Button variant="main" size="lg" icon="download" onClick={download}>Download</Button>
      </SystemCard>
    )
  }

  return (
    <main style={{ maxWidth: 440, margin: '0 auto', padding: '64px 24px', color: 'var(--label-primary)' }}>
      <h1 style={{ fontSize: 26, fontWeight: 800 }}>Your ETA data</h1>
      {state === 'login' && <p style={{ margin: '12px 0' }}><a href={`/login?next=/account/data/${params.id}`}>Sign in</a> to download it.</p>}
      {state === 'gone' && <p style={{ margin: '12px 0' }}>This link has expired. Ask for a new copy in Settings → Privacy.</p>}
      {state === 'ready' && <button className="btn btn-primary" style={{ marginTop: 16 }} onClick={download}>Download</button>}
    </main>
  )
}
