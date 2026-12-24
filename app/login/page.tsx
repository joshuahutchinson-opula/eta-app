// app/login/page.tsx — signing up and in (Spec 6): Continue with Apple,
// Google or email. Email sends a 6-digit code instead of a password; a new
// email then asks for a name, "Where do you live?" and the terms. Existing
// password accounts can still sign in with their password.
'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import Icon from '@/lib/icons'
import LinkedText, { safeNext } from '@/components/LinkedText'
import { useErrorText, useLang, usePatois } from '@/lib/i18n-client'
import { signIn } from '@/lib/auth-client'
import { afterSignIn, authPost, rememberLink } from '@/lib/auth-flow'

type Step = 'email' | 'code' | 'profile' | 'password'

const field = { flex: 1, background: 'none', border: 'none', color: 'var(--label-primary)', fontSize: '16px', outline: 'none', fontFamily: 'inherit' } as const

export default function LoginPage() {
  const patois = usePatois()
  const { t } = useLang()
  const errorText = useErrorText()
  const router = useRouter()
  const [step, setStep] = useState<Step>('email')
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [residence, setResidence] = useState<'VISITOR' | 'LOCAL' | null>(null)
  const [terms, setTerms] = useState(false)
  // Bring Your Crew: a code typed at sign-up works the same as an invite link (Spec 2).
  const [crewCode, setCrewCode] = useState('')
  const [ticket, setTicket] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [next, setNext] = useState<string | null>(null)
  // Social sign-in buttons only appear for providers configured on the server.
  const [providers, setProviders] = useState<{ google: boolean; apple: boolean }>({ google: false, apple: false })

  const done = async (token: string, user: Parameters<typeof signIn>[1]) => {
    signIn(token, user)
    if (crewCode.trim()) rememberLink({ referralCode: crewCode.trim().toUpperCase() })
    await afterSignIn()
    router.replace(next ?? '/')
  }

  useEffect(() => {
    fetch('/api/auth/providers').then(r => (r.ok ? r.json() : null)).then(p => { if (p) setProviders(p) }).catch(() => {})
    const q = new URLSearchParams(window.location.search)
    setNext(safeNext(q.get('next')))
    // Links opened before signing up are linked at sign-up (Spec 2, 4, 6).
    if (q.get('ref')) rememberLink({ referralCode: q.get('ref')! })
    if (q.get('trip')) rememberLink({ tripCode: q.get('trip')! })
    if (q.get('partner')) rememberLink({ partnerCode: q.get('partner')! })
    if (q.get('expired')) setNotice(t('m.login.expired'))
    if (q.get('error')) setError(t('m.login.socialFailed'))
    // Back from Google/Apple: the session token arrives in the fragment (#oauth=…).
    const oauth = new URLSearchParams(window.location.hash.slice(1)).get('oauth')
    if (oauth) {
      history.replaceState(null, '', window.location.pathname + window.location.search)
      setLoading(true)
      fetch('/api/auth/verify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: oauth }) })
        .then(r => (r.ok ? r.json() : Promise.reject()))
        .then(data => done(oauth, data.user))
        .catch(() => { setError(t('m.login.socialFailed')); setLoading(false) })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const run = async (fn: () => Promise<void>) => {
    setLoading(true)
    setError(null)
    try { await fn() } catch (e) { setError(errorText(e)) } finally { setLoading(false) }
  }

  const sendCode = () => run(async () => {
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) { setError(t('m.err.invalid')); return }
    const r = await authPost('/api/auth/email/start', { email: email.trim() })
    if (!r.ok) { setError(r.data.error ?? 'Something went wrong'); return }
    setCode('')
    setStep('code')
  })

  const checkCode = () => run(async () => {
    const r = await authPost('/api/auth/email/verify', { email: email.trim(), code: code.trim() })
    if (!r.ok) { setError(r.data.error ?? 'Something went wrong'); return }
    if (r.data.needsProfile) { setTicket(r.data.signupTicket); setStep('profile'); return }
    await done(r.data.token, r.data.user)
  })

  const finishSignUp = () => run(async () => {
    if (!name.trim() || !residence) { setError('Add your name and where you live'); return }
    if (!terms) { setError('Agree to the Terms and Privacy Policy to continue'); return }
    const r = await authPost('/api/auth/signup', { signupTicket: ticket, name: name.trim(), residence, acceptTerms: true })
    if (!r.ok) { setError(r.data.error ?? 'Something went wrong'); if (r.data.code === 'EXPIRED') setStep('email'); return }
    await done(r.data.token, r.data.user)
  })

  const passwordSignIn = () => run(async () => {
    const r = await authPost('/api/auth/login', { email: email.trim(), password })
    if (!r.ok) { setError(r.data.error ?? 'Something went wrong'); return }
    await done(r.data.token, r.data.user)
  })

  const socialButton = (provider: 'google' | 'apple', label: string) => (
    <a
      href={`/api/auth/oauth/${provider}`}
      className="btn"
      style={{ textDecoration: 'none', marginBottom: '10px', background: provider === 'apple' ? 'var(--label-primary)' : 'var(--system-bg-elevated)', color: provider === 'apple' ? 'var(--system-bg)' : 'var(--label-primary)', border: provider === 'google' ? '1px solid var(--separator)' : 'none' }}
    >
      {label}
    </a>
  )

  const legal = { terms: { href: '/terms', label: t('m.legal.terms') }, privacy: { href: '/privacy', label: t('m.legal.privacy') } }

  return (
    <main style={{ minHeight: '100vh', position: 'relative', zIndex: 1, display: 'flex', flexDirection: 'column', background: 'var(--system-bg)' }}>
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center', padding: '24px', maxWidth: '400px', margin: '0 auto', width: '100%' }}>
        <h1 style={{ fontSize: '28px', fontWeight: 800, marginBottom: '8px', color: 'var(--label-primary)' }}>
          {step === 'profile' ? 'Nearly there' : patois.ctaWelcome}
        </h1>
        <p style={{ fontSize: '14px', color: 'var(--label-secondary)', marginBottom: '30px' }}>
          {step === 'code' ? `We sent a 6-digit code to ${email.trim()}.` : step === 'profile' ? 'Tell us who you are.' : t('m.login.subtitle')}
        </p>

        {notice && <div className="card" role="status" style={{ padding: '12px', marginBottom: '16px', cursor: 'default' }}><p style={{ fontSize: '13px', color: 'var(--label-primary)' }}>{notice}</p></div>}
        {error && <div className="card" role="alert" style={{ padding: '12px', marginBottom: '16px', cursor: 'default' }}><p style={{ fontSize: '13px', color: 'var(--error)' }}>{error}</p></div>}

        {step === 'email' && (
          <>
            {(providers.google || providers.apple) && (
              <>
                {providers.apple && socialButton('apple', t('m.login.apple'))}
                {providers.google && socialButton('google', t('m.login.google'))}
                <p style={{ textAlign: 'center', fontSize: '12px', color: 'var(--label-secondary)', margin: '0 0 6px' }}><LinkedText text={t('m.login.socialTerms')} links={legal} /></p>
                <p style={{ textAlign: 'center', fontSize: '13px', color: 'var(--label-secondary)', margin: '6px 0 16px' }}>{t('m.login.or')}</p>
              </>
            )}
            <label className="card" style={{ display: 'flex', alignItems: 'center', padding: '12px 16px', gap: '8px', marginBottom: '16px', cursor: 'text', minHeight: 44 }}>
              <Icon name="user" size={18} />
              <input type="email" autoComplete="email" placeholder={t('m.login.email')} aria-label={t('m.login.email')} value={email} onChange={e => setEmail(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') sendCode() }} style={field} />
            </label>
            <button className="btn btn-primary" onClick={sendCode} disabled={loading}>{loading ? patois.loadingHome : 'Continue with email'}</button>
            <button className="tap" onClick={() => { setError(null); setStep('password') }} style={{ marginTop: '16px', background: 'none', border: 'none', color: 'var(--rum-text)', fontWeight: 600, fontSize: '13px', minHeight: '32px' }}>
              Have a password? Sign in with it
            </button>
          </>
        )}

        {step === 'code' && (
          <>
            <label className="card" style={{ display: 'flex', alignItems: 'center', padding: '12px 16px', gap: '8px', marginBottom: '16px', cursor: 'text', minHeight: 44 }}>
              <Icon name="lock" size={18} />
              <input inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="6-digit code" aria-label="6-digit code" value={code} onChange={e => setCode(e.target.value.replace(/\D/g, ''))} onKeyDown={e => { if (e.key === 'Enter') checkCode() }} style={{ ...field, letterSpacing: '6px', fontSize: '22px' }} autoFocus />
            </label>
            <button className="btn btn-primary" onClick={checkCode} disabled={loading || code.length !== 6}>{loading ? patois.loadingHome : 'Continue'}</button>
            <button onClick={sendCode} disabled={loading} style={{ marginTop: '16px', background: 'none', border: 'none', color: 'var(--rum-text)', fontWeight: 600, fontSize: '13px', minHeight: '32px' }}>Send a new code</button>
            <button className="tap" onClick={() => setStep('email')} style={{ background: 'none', border: 'none', color: 'var(--label-secondary)', fontSize: '13px', minHeight: '32px' }}>Use another email</button>
          </>
        )}

        {step === 'profile' && (
          <>
            <label className="card" style={{ display: 'flex', alignItems: 'center', padding: '12px 16px', gap: '8px', marginBottom: '16px', cursor: 'text', minHeight: 44 }}>
              <Icon name="user" size={18} />
              <input autoComplete="name" placeholder="Your name" aria-label="Your name" value={name} onChange={e => setName(e.target.value)} style={field} />
            </label>
            <p style={{ fontSize: '15px', fontWeight: 700, marginBottom: '8px', color: 'var(--label-primary)' }}>Where do you live?</p>
            <div style={{ display: 'flex', gap: '8px', marginBottom: '16px' }}>
              {([['LOCAL', 'Jamaica'], ['VISITOR', 'Another country']] as const).map(([v, label]) => (
                <button key={v} onClick={() => setResidence(v)} aria-pressed={residence === v} className={`chip ${residence === v ? 'active' : ''}`} style={{ flex: 1, minHeight: '44px' }}>{label}</button>
              ))}
            </div>
            <label style={{ display: 'flex', gap: '10px', alignItems: 'flex-start', fontSize: '13px', color: 'var(--label-secondary)', marginBottom: '16px' }}>
              <input type="checkbox" checked={terms} onChange={e => setTerms(e.target.checked)} style={{ marginTop: '2px' }} />
              <span>I agree to the <Link href="/terms" style={{ color: 'var(--rum-text)' }}>{t('m.legal.terms')}</Link> and <Link href="/privacy" style={{ color: 'var(--rum-text)' }}>{t('m.legal.privacy')}</Link>.</span>
            </label>
            <label className="card" style={{ display: 'flex', alignItems: 'center', padding: '12px 16px', gap: '8px', marginBottom: '16px', cursor: 'text', minHeight: 44 }}>
              <Icon name="users" size={18} />
              <input autoCapitalize="characters" placeholder="Friend's code (optional)" aria-label="Friend's code (optional)" value={crewCode} onChange={e => setCrewCode(e.target.value)} style={field} />
            </label>
            <button className="btn btn-primary" onClick={finishSignUp} disabled={loading}>{loading ? patois.loadingHome : 'Create my account'}</button>
          </>
        )}

        {step === 'password' && (
          <>
            <label className="card" style={{ display: 'flex', alignItems: 'center', padding: '12px 16px', gap: '8px', marginBottom: '12px', cursor: 'text', minHeight: 44 }}>
              <Icon name="user" size={18} />
              <input type="email" autoComplete="email" placeholder={t('m.login.email')} aria-label={t('m.login.email')} value={email} onChange={e => setEmail(e.target.value)} style={field} />
            </label>
            <label className="card" style={{ display: 'flex', alignItems: 'center', padding: '12px 16px', gap: '8px', marginBottom: '8px', cursor: 'text', minHeight: 44 }}>
              <Icon name="lock" size={18} />
              <input type="password" autoComplete="current-password" placeholder={t('m.login.password')} aria-label={t('m.login.password')} value={password} onChange={e => setPassword(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') passwordSignIn() }} style={field} />
            </label>
            <Link href="/forgot-password" style={{ alignSelf: 'flex-end', fontSize: '13px', fontWeight: 600, color: 'var(--rum-text)', textDecoration: 'none', marginBottom: '16px', minHeight: '32px', display: 'flex', alignItems: 'center' }}>{t('m.login.forgot')}</Link>
            <button className="btn btn-primary" onClick={passwordSignIn} disabled={loading}>{loading ? patois.loadingHome : patois.ctaPrimary}</button>
            <p style={{ textAlign: 'center', fontSize: '13px', color: 'var(--label-secondary)', marginTop: '14px' }}>Next time, skip the password: sign in with a code sent to your email.</p>
            <button className="tap" onClick={() => setStep('email')} style={{ background: 'none', border: 'none', color: 'var(--rum-text)', fontWeight: 600, fontSize: '13px', minHeight: '32px' }}>Use an email code instead</button>
          </>
        )}

        <p style={{ textAlign: 'center', marginTop: '16px', fontSize: '12px', color: 'var(--label-secondary)' }}>
          <Link href="/terms" className="tap" style={{ color: 'inherit' }}>{t('m.legal.terms')}</Link> · <Link href="/privacy" className="tap" style={{ color: 'inherit' }}>{t('m.legal.privacy')}</Link>
        </p>
      </div>
    </main>
  )
}
