// app/account/security/page.tsx — Settings → Sign-in and security (Spec 6):
// email and phone (with verification), Face ID, signed-in phones, sign out
// everywhere.
'use client'

import { useCallback, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { apiJson } from '@/lib/api-client'
import { getCurrentUser, setCurrentUser, logout } from '@/lib/auth-client'
import { apiWith, confirmItsYou, turnOnFaceId } from '@/lib/step-up-client'
import { errorText } from '@/lib/errors'

interface Phone { id: string; device: string; lastUsedAt: string; current: boolean }

const row = { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', padding: '14px 16px', borderBottom: '1px solid var(--separator)' } as const

export default function SecurityPage() {
  const router = useRouter()
  const [phones, setPhones] = useState<Phone[]>([])
  const [user, setUser] = useState<Record<string, any> | null>(null)
  const [phone, setPhone] = useState('')
  const [codeSent, setCodeSent] = useState<null | { at: number; channel: string }>(null)
  const [code, setCode] = useState('')
  const [msg, setMsg] = useState<string | null>(null)

  const load = useCallback(async () => {
    const [s, me] = await Promise.all([apiJson<{ sessions: Phone[] }>('/api/account/sessions'), apiJson<{ user: Record<string, any> }>('/api/users/me')])
    setPhones(s.sessions)
    setUser(me.user)
    setPhone(me.user?.phone ?? '')
  }, [])
  useEffect(() => { if (!getCurrentUser()) router.replace('/login?next=/account/security'); else load().catch(e => setMsg(errorText(e, 'en'))) }, [load, router])

  const act = (fn: () => Promise<unknown>) => async () => { setMsg(null); try { await fn() } catch (e) { setMsg(errorText(e, 'en')) } }

  const sendPhoneCode = (channel: 'sms' | 'whatsapp' | 'call') => act(async () => {
    const changing = user?.phoneVerifiedAt && user?.phone && phone.replace(/\D/g, '') !== String(user.phone).replace(/\D/g, '')
    const headers = changing ? await confirmItsYou('change_contact') : {}
    if (headers === null) return
    await apiWith('/api/account/phone/start', headers, { body: { phone, channel } })
    setCodeSent({ at: Date.now(), channel })
  })
  const confirmPhone = act(async () => {
    const r = await apiJson<{ user: never }>('/api/account/phone/confirm', { body: { phone, code } })
    setCurrentUser(r.user)
    setCodeSent(null); setCode('')
    setMsg('Phone verified.')
    await load()
  })
  const changeEmail = act(async () => {
    const next = window.prompt('New email address')
    if (!next) return
    const headers = await confirmItsYou('change_contact')
    if (!headers) return
    await apiWith('/api/account/email/start', headers, { body: { email: next } })
    const c = window.prompt(`Enter the 6-digit code we sent to ${next}`)
    if (!c) return
    const r = await apiJson<{ user: never }>('/api/account/email/confirm', { body: { email: next, code: c } })
    setCurrentUser(r.user)
    await load()
  })
  const signOutPhone = (id: string, current: boolean) => act(async () => {
    await apiJson('/api/account/sessions', { method: 'DELETE', body: { id } })
    if (current) { await logout(); router.replace('/login'); return }
    await load()
  })
  const everywhere = act(async () => {
    if (!window.confirm('Sign out of ETA on every phone, including this one?')) return
    await apiJson('/api/account/sessions', { method: 'DELETE', body: { all: true } })
    await logout()
    router.replace('/login')
  })
  const faceId = act(async () => { await turnOnFaceId(); setMsg('Face ID is on for this phone.') })

  const canFallback = codeSent && Date.now() - codeSent.at > 30_000

  return (
    <main style={{ maxWidth: 520, margin: '0 auto', padding: '24px 16px 96px', color: 'var(--label-primary)' }}>
      <button className="tap" onClick={() => router.back()} style={{ background: 'none', border: 'none', color: 'var(--rum-text)', fontWeight: 600, minHeight: 44 }}>‹ Back</button>
      <h1 style={{ fontSize: 28, fontWeight: 800, margin: '8px 0 20px' }}>Sign-in and security</h1>
      {msg && <div className="card" role="status" style={{ padding: 12, marginBottom: 16 }}>{msg}</div>}

      <section className="card" style={{ padding: 0, marginBottom: 20 }}>
        <div style={row}><div><div style={{ fontWeight: 600 }}>Email</div><div style={{ fontSize: 13, color: 'var(--label-secondary)' }}>{user?.email}</div></div><button className="chip" onClick={changeEmail}>Change</button></div>
        <div style={{ ...row, flexDirection: 'column', alignItems: 'stretch' }}>
          <div style={{ fontWeight: 600 }}>Phone {user?.phoneVerifiedAt ? '· verified' : ''}</div>
          <p style={{ fontSize: 13, color: 'var(--label-secondary)', margin: '4px 0 8px' }}>Needed to top up, pay and earn points. One account per number.</p>
          <input value={phone} onChange={e => setPhone(e.target.value)} placeholder="+1 876 555 0100" inputMode="tel" autoComplete="tel" style={{ padding: 12, borderRadius: 12, border: '1px solid var(--separator)', background: 'var(--system-bg)', color: 'inherit', fontSize: 16 }} />
          {!codeSent ? (
            <button className="btn btn-primary" style={{ marginTop: 10 }} onClick={sendPhoneCode('sms')}>Text me a code</button>
          ) : (
            <>
              <input value={code} onChange={e => setCode(e.target.value.replace(/\D/g, ''))} inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="6-digit code" style={{ marginTop: 10, padding: 12, borderRadius: 12, border: '1px solid var(--separator)', background: 'var(--system-bg)', color: 'inherit', fontSize: 18, letterSpacing: 4 }} />
              <button className="btn btn-primary" style={{ marginTop: 10 }} onClick={confirmPhone} disabled={code.length !== 6}>Verify</button>
              <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                <button className="chip" disabled={!canFallback} onClick={sendPhoneCode('whatsapp')}>Send by WhatsApp</button>
                <button className="chip" disabled={!canFallback || codeSent.channel === 'sms'} onClick={sendPhoneCode('call')}>Call me</button>
              </div>
            </>
          )}
        </div>
        <div style={row}><div><div style={{ fontWeight: 600 }}>Face ID or fingerprint</div><div style={{ fontSize: 13, color: 'var(--label-secondary)' }}>Asked before refunds, sending tickets and changing your email or phone.</div></div><button className="chip" onClick={faceId}>Turn on</button></div>
      </section>

      <h2 style={{ fontSize: 17, fontWeight: 700, margin: '0 0 8px' }}>Signed-in phones</h2>
      <section className="card" style={{ padding: 0, marginBottom: 16 }}>
        {phones.map(p => (
          <div key={p.id} style={row}>
            <div><div style={{ fontWeight: 600 }}>{p.device}{p.current ? ' · this phone' : ''}</div><div style={{ fontSize: 13, color: 'var(--label-secondary)' }}>Last used {new Date(p.lastUsedAt).toLocaleString()}</div></div>
            <button className="chip" onClick={signOutPhone(p.id, p.current)}>Sign out</button>
          </div>
        ))}
      </section>
      <button className="btn" onClick={everywhere} style={{ color: 'var(--error)' }}>Sign out everywhere</button>
    </main>
  )
}
