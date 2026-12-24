// app/account/privacy/page.tsx — Settings → Privacy (Spec 6): Download my
// data, the ID check for 18+, and Close account (shows what will happen first).
'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { apiJson } from '@/lib/api-client'
import { getCurrentUser, logout } from '@/lib/auth-client'
import { apiWith, confirmItsYou } from '@/lib/step-up-client'
import { errorText } from '@/lib/errors'
import { formatCents } from '@/lib/money'

interface Preview { walletCents: number; walletHeld: boolean; bookings: Array<{ id: string; title: string; refundCents: number }>; tickets: Array<{ id: string; title: string; refundCents: number }>; points: number; blockedByBusiness: string[] }

export default function PrivacyPage() {
  const router = useRouter()
  const [msg, setMsg] = useState<string | null>(null)
  const [preview, setPreview] = useState<Preview | null>(null)
  useEffect(() => { if (!getCurrentUser()) router.replace('/login?next=/account/privacy') }, [router])

  const act = (fn: () => Promise<unknown>) => async () => { setMsg(null); try { await fn() } catch (e) { setMsg(errorText(e, 'en')) } }
  const download = act(async () => { await apiJson('/api/account/export', { body: {} }); setMsg('We’ve emailed you a link to your data.') })
  const verifyId = act(async () => { const s = await apiJson<{ url: string }>('/api/account/id/start', { body: {} }); window.location.href = s.url })
  const startClose = act(async () => setPreview(await apiJson<Preview>('/api/account/close')))
  const close = act(async () => {
    const headers = await confirmItsYou('close_account')
    if (!headers) return
    await apiWith('/api/account/close', headers, { body: {} })
    await logout()
    router.replace('/?closed=1')
  })

  return (
    <main style={{ maxWidth: 520, margin: '0 auto', padding: '24px 16px 96px', color: 'var(--label-primary)' }}>
      <button className="tap" onClick={() => router.back()} style={{ background: 'none', border: 'none', color: 'var(--rum-text)', fontWeight: 600, minHeight: 44 }}>‹ Back</button>
      <h1 style={{ fontSize: 28, fontWeight: 800, margin: '8px 0 20px' }}>Privacy</h1>
      {msg && <div className="card" role="status" style={{ padding: 12, marginBottom: 16 }}>{msg}</div>}
      <section className="card" style={{ padding: 16, marginBottom: 16 }}>
        <h2 style={{ fontSize: 17, fontWeight: 700 }}>Verify once, skip ID checks at the door</h2>
        <p style={{ fontSize: 14, color: 'var(--label-secondary)', margin: '6px 0 12px' }}>A photo of your passport or ID and a selfie, checked in about a minute. ETA keeps only the result.</p>
        <button className="btn btn-primary" onClick={verifyId}>Verify my ID</button>
      </section>
      <section className="card" style={{ padding: 16, marginBottom: 16 }}>
        <h2 style={{ fontSize: 17, fontWeight: 700 }}>Download my data</h2>
        <p style={{ fontSize: 14, color: 'var(--label-secondary)', margin: '6px 0 12px' }}>Your account, trips, bookings, tickets, payments and points, emailed to you as a file.</p>
        <button className="btn" onClick={download}>Email me my data</button>
      </section>
      <section className="card" style={{ padding: 16 }}>
        <h2 style={{ fontSize: 17, fontWeight: 700, color: 'var(--error)' }}>Close account</h2>
        {!preview ? (
          <button className="btn" style={{ marginTop: 12 }} onClick={startClose}>See what happens</button>
        ) : preview.blockedByBusiness.length ? (
          <p style={{ fontSize: 14, marginTop: 8 }}>Hand over or close {preview.blockedByBusiness.join(', ')} in the business app first.</p>
        ) : (
          <>
            <ul style={{ fontSize: 14, lineHeight: 1.6, margin: '10px 0 12px 18px' }}>
              <li>{formatCents(preview.walletCents, 'USD')} wallet balance refunded to your card{preview.walletHeld ? ' (after ETA’s review of your account)' : ''}</li>
              {preview.bookings.map(b => <li key={b.id}>{b.title} cancelled: {formatCents(b.refundCents, 'USD')} back</li>)}
              {preview.tickets.map(t => <li key={t.id}>{t.title} ticket cancelled: {formatCents(t.refundCents, 'USD')} back</li>)}
              <li>{preview.points.toLocaleString()} points lost</li>
              <li>Your details are wiped after 30 days. Sign in before then to reopen your account.</li>
            </ul>
            <button className="btn" style={{ background: 'var(--error-fill)', color: '#fff' }} onClick={close}>Close my account</button>
          </>
        )}
      </section>
    </main>
  )
}
