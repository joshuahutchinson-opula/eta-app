// app/account/not-me/page.tsx — "This wasn't me" from a new sign-in email.
'use client'

import { useState } from 'react'
import { SystemCard } from '@/components/SystemCard'
import { Button, useWide } from '@/components/ui'

export default function NotMePage() {
  const [state, setState] = useState<'ask' | 'done' | 'error'>('ask')
  const [busy, setBusy] = useState(false)
  const wide = useWide()
  const confirm = async () => {
    const token = window.location.hash.slice(1)
    const r = await fetch('/api/account/not-me', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token }) })
    setState(r.ok ? 'done' : 'error')
  }
  if (wide) {
    if (state === 'done') return (
      <SystemCard status icon="shield" tone="bad" title="We signed out every device" text="Your wallet is paused until you sign in again. Nobody can pay or send tickets. ETA support will contact you to sort it out.">
        <Button variant="main" size="lg" href="/login">Sign in again</Button>
      </SystemCard>
    )
    if (state === 'error') return (
      <SystemCard status icon="clock" tone="grey" title="That link has expired" text="Sign in and use Settings → Sign out everywhere.">
        <Button variant="main" size="lg" href="/login">Sign in</Button>
      </SystemCard>
    )
    return (
      <SystemCard icon="shield" tone="bad" title="Wasn’t you?" text="We’ll sign out every phone, pause your wallet and open a support chat.">
        <Button variant="main" size="lg" loading={busy} onClick={async () => { setBusy(true); try { await confirm() } finally { setBusy(false) } }}>Secure my account</Button>
      </SystemCard>
    )
  }

  return (
    <main style={{ maxWidth: 440, margin: '0 auto', padding: '64px 24px', color: 'var(--label-primary)' }}>
      <h1 style={{ fontSize: 26, fontWeight: 800 }}>{state === 'done' ? 'Your account is safe' : 'Wasn’t you?'}</h1>
      <p style={{ fontSize: 15, color: 'var(--label-secondary)', margin: '10px 0 20px' }}>
        {state === 'done' ? 'Every phone is signed out and your wallet is paused. ETA support will contact you to sort it out.' : state === 'error' ? 'That link has expired. Sign in and use Settings → Sign out everywhere.' : 'We’ll sign out every phone, pause your wallet and open a support chat.'}
      </p>
      {state === 'ask' && <button className="btn btn-primary" onClick={confirm}>Secure my account</button>}
    </main>
  )
}
