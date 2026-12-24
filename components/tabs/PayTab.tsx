// components/tabs/PayTab.tsx — Scan & Pay (route /pay, kept alive by
// components/TabKeeper; the camera only runs while this tab is on screen),
// the middle ETA button. One scanner: scanning
// a vendor's ETA QR card logs the visit (points, first-visit bonus, that
// vendor's rewards unlocked; lib/visit-client.ts) and goes straight on to
// paying that vendor — amount, tip, how to pay — ending on the receipt.
// Below the scanner: the wallet balance and payment history. Payments
// aren't live yet: only the ETA Wallet can pay (when it covers the bill);
// the other methods show greyed out as "Coming soon" (lib/flags.ts).
// Paying needs the vendor's live QR (Business App → Show QR; Spec 1: no
// paying without scanning it): its code shows the real business name, and a
// bill if the vendor made one (then the amount is the bill's and can't be
// changed). The printed QR card logs the visit only.
// /v/<token> (the phone camera) and ?code= land here mid-flow; ?via=explore
// (from Explore mode) lets the scan reach quest checkpoints' explorer perks.
'use client'

import { refreshMe } from '@/lib/rewards-client'
import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import Icon from '@/lib/icons'
import Img from '@/components/Img'
import Price from '@/components/Price'
import QrScanner from '@/components/QrScanner'
import { useTabActive } from '@/components/TabKeeper'
import ErrorState from '@/components/ErrorState'
import Dock from '@/components/Dock'
import { HandoffCard, useWide } from '@/components/ui'
import { getCurrentUser, setCurrentUser, type CurrentUser } from '@/lib/auth-client'
import { apiJson } from '@/lib/api-client'
import { useErrorText, useLang, usePatois } from '@/lib/i18n-client'
import { ApiError } from '@/lib/errors'
import { currentRate, useCurrency } from '@/lib/currency'
import { LocationError, submitVisit, type VisitResult } from '@/lib/visit-client'
import { hapticBookingConfirmed, triggerHaptic } from '@/lib/haptics'
import ComingSoon from '@/components/ComingSoon'
import { useFlags } from '@/lib/flags-client'

type Stage = 'scan' | 'checking' | 'pay'

interface PayVendor { id: string; name: string; image: string | null; neighborhood?: string }
interface Transaction {
  id: string
  amount: number
  type: 'PAYMENT' | 'REWARD' | 'TOPUP' | 'TRANSFER' | 'REFUND'
  status: 'PENDING' | 'COMPLETED' | 'FAILED'
  createdAt: string
  vendor?: { name: string } | null
  description?: string | null
}

const TIP_PRESETS = [10, 15, 20]
const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', '⌫']
/** Shown greyed out until real payments exist. */
const SOON_RAILS = ['Lynk', 'Stripe', 'JAM-DEX'] as const
function newRequestKey() { return `pay-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}` }
const isCredit = (type: Transaction['type']) => type === 'REWARD' || type === 'TOPUP' || type === 'REFUND'

export default function ScanAndPayPage() {
  const tabActive = useTabActive('/pay')
  const wide = useWide()
  const patois = usePatois()
  const router = useRouter()
  const { t, lang } = useLang()
  const errorText = useErrorText()
  const { currency } = useCurrency()
  const locale = lang === 'en' ? 'en-US' : lang
  const [mounted, setMounted] = useState(false)
  const [user, setUser] = useState<CurrentUser | null>(null)
  const [stage, setStage] = useState<Stage>('scan')
  const [scanKey, setScanKey] = useState(0)
  const [scanError, setScanError] = useState<string | null>(null)
  const [vendor, setVendor] = useState<PayVendor | null>(null)
  // The live pay code scanned from the vendor's screen, and its bill if any.
  const [payCode, setPayCode] = useState<string | null>(null)
  const [bill, setBill] = useState<{ id: string; amountCents: number; items: unknown } | null>(null)
  const [visit, setVisit] = useState<VisitResult | null>(null)
  const [visitNote, setVisitNote] = useState<string | null>(null)
  const [amount, setAmount] = useState('')
  const [tipChoice, setTipChoice] = useState<number | 'custom' | null>(null)
  const [customTip, setCustomTip] = useState('')
  const [paying, setPaying] = useState(false)
  const [payError, setPayError] = useState<string | null>(null)
  // One key per payment on this screen: a double tap or a retry pays once (Spec 1).
  const requestKey = useRef<string>(newRequestKey())
  const { paymentsLive } = useFlags()
  const [transactions, setTransactions] = useState<Transaction[] | null>(null)
  const [txFailed, setTxFailed] = useState(false)
  const viaRef = useRef<'explore' | undefined>(undefined)

  const loadTransactions = useCallback(async () => {
    setTxFailed(false)
    try { const d = await apiJson<Transaction[]>('/api/transactions'); setTransactions(Array.isArray(d) ? d : []) } catch { setTxFailed(true) }
  }, [])

  // ---- Scan → visit → pay ------------------------------------------------
  const handleCode = useCallback(async (code: string) => {
    setScanError(null)
    setVisitNote(null)
    setVisit(null)
    setStage('checking')
    // A live pay code from the vendor's screen (signed by ETA): pay straight away.
    if (/^eyJ[\w-]+\.[\w-]+\.[\w-]+$/.test(code)) {
      try {
        const s = await apiJson<{ vendor: PayVendor; bill: { id: string; amountCents: number; items: unknown } | null }>('/api/pay/scan', { method: 'POST', body: { code } })
        setPayCode(code)
        setVendor(s.vendor)
        setBill(s.bill)
        if (s.bill) setAmount((s.bill.amountCents / 100).toFixed(2))
        setStage('pay')
      } catch (e) {
        setScanError(errorText(e)); setStage('scan'); setScanKey(k => k + 1)
      }
      return
    }
    // Who the card belongs to (for paying) and the visit, together.
    const who = apiJson<{ vendor: PayVendor }>(`/api/visits/vendor?code=${encodeURIComponent(code)}`).then(d => d.vendor).catch(() => null)
    try {
      const result = await submitVisit(code, viaRef.current)
      setVisit(result)
      const u = getCurrentUser()
      if (u) setUser({ ...u, points: result.totalPoints })
      refreshMe()
      setVendor((await who) ?? { id: result.vendor.id, name: result.vendor.name, image: null })
      setStage('pay')
    } catch (e) {
      if (e instanceof ApiError && e.code === 'QR_INVALID') { setScanError(errorText(e)); setStage('scan'); setScanKey(k => k + 1); return }
      const found = await who
      if (!found) { setScanError(errorText(e)); setStage('scan'); setScanKey(k => k + 1); return }
      // Can't log the visit, but they can still pay the vendor.
      setVisitNote(e instanceof LocationError ? t('m.scan.needLocation') : errorText(e))
      setVendor(found)
      setStage('pay')
    }
  }, [errorText, t])

  useEffect(() => {
    const current = getCurrentUser()
    setUser(current)
    if (current) {
      apiJson<{ user: CurrentUser }>('/api/users/me').then(d => { if (d.user) { setCurrentUser(d.user); setUser(d.user) } }).catch(() => {})
      loadTransactions()
      const params = new URLSearchParams(window.location.search)
      if (params.get('via') === 'explore') viaRef.current = 'explore'
      const code = params.get('code')
      if (code) { window.history.replaceState(null, '', viaRef.current ? '/pay?via=explore' : '/pay'); handleCode(code) }
    }
    // Old builds kept made-up demo cards here.
    try { localStorage.removeItem('etaWalletCards') } catch {}
    setMounted(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Typed in the traveler's currency; everything is stored in USD.
  const entered = Math.max(0, parseFloat(amount || '0') || 0)
  const base = bill ? bill.amountCents / 100 : Math.round((currency === 'JMD' ? entered / currentRate() : entered) * 100) / 100
  const tip = tipChoice === 'custom'
    ? Math.max(0, parseFloat(customTip || '0') || 0)
    : tipChoice ? Math.round(base * tipChoice) / 100 : 0
  const total = Math.round((base + tip) * 100) / 100
  const balance = user?.walletBalance ?? 0
  const walletOk = balance >= total && total > 0

  const keypad = (key: string) => {
    if (bill) return
    if (key === '⌫') setAmount(a => a.slice(0, -1))
    else if (key === '.' && amount.includes('.')) return
    else if (/\.\d{2}$/.test(amount)) return
    else setAmount(a => (a === '0' && key !== '.' ? key : a + key))
    triggerHaptic('selection')
  }

  // Amounts go in the currency the guest sees; the server converts at the day's rate and records both.
  const payBody = () => {
    const shown = (usd: number) => Math.round((currency === 'JMD' ? usd * currentRate() : usd) * 100)
    return { code: payCode, ...(bill ? {} : { amountCents: Math.round(entered * 100) }), tipCents: shown(tip), currency, requestKey: requestKey.current, rail: 'ETA Wallet' }
  }

  // "Top up $X and pay": the wallet is short, so the card covers exactly the difference and the payment completes once WiPay confirms.
  const topUpAndPay = async () => {
    if (!user || !vendor || !base || paying || !payCode) return
    setPaying(true)
    setPayError(null)
    try {
      const data = await apiJson<{ checkoutUrl: string | null }>('/api/pay/topup', { method: 'POST', body: payBody() })
      if (data.checkoutUrl) window.location.href = data.checkoutUrl
    } catch (e) {
      setPayError(e instanceof ApiError || e instanceof Error ? errorText(e) : patois.errorPaymentFailed)
    } finally {
      setPaying(false)
    }
  }

  const pay = async () => {
    if (!user || !vendor || !base || paying || !walletOk || !payCode) return
    setPaying(true)
    setPayError(null)
    try {
      const data = await apiJson<{ transactionId: string; points: number | null; walletBalance: number | null }>('/api/pay', {
        method: 'POST',
        body: payBody()
      })
      const updated = { ...user, ...(typeof data.points === 'number' ? { points: data.points } : {}), ...(typeof data.walletBalance === 'number' ? { walletBalance: data.walletBalance } : {}) }
      setCurrentUser(updated)
      setUser(updated)
      refreshMe()
      hapticBookingConfirmed()
      // "How was <vendor>?" comes up over the receipt.
      setTimeout(() => window.dispatchEvent(new CustomEvent('eta-review-check')), 2500)
      router.push(`/receipt/${data.transactionId}`)
    } catch (e) {
      setPayError(e instanceof ApiError || e instanceof Error ? errorText(e) : patois.errorPaymentFailed)
    } finally {
      setPaying(false)
    }
  }

  const reset = () => {
    requestKey.current = newRequestKey()
    setStage('scan')
    setVendor(null)
    setPayCode(null)
    setBill(null)
    setVisit(null)
    setVisitNote(null)
    setAmount('')
    setTipChoice(null)
    setCustomTip('')
    setPayError(null)
    setScanKey(k => k + 1)
  }

  const heading = (eyebrow: string, title: string) => (
    <div className="section-header"><div className="section-heading"><span className="section-eyebrow">{eyebrow}</span><span className="section-title">{title}</span></div></div>
  )

  if (!mounted) return <main style={{ minHeight: '100dvh', background: 'var(--system-bg)', paddingBottom: '80px' }}><Dock /></main>

  if (!user) {
    return (
      <main style={{ minHeight: '100dvh', background: 'var(--system-bg)', paddingBottom: '80px' }}>
        <div className="empty-state" style={{ minHeight: '70vh' }}>
          <Icon name="qr" size={32} style={{ color: 'var(--label-tertiary)' }} />
          <p style={{ fontSize: '17px', fontWeight: 600, color: 'var(--label-primary)' }}>{t('m.sp.loginTitle')}</p>
          <p style={{ fontSize: '15px', color: 'var(--label-secondary)' }}>{t('m.sp.loginBody')}</p>
          <Link href="/login?next=/pay" className="btn btn-primary" style={{ marginTop: '8px', textDecoration: 'none' }}>{t('m.profile.login')}</Link>
        </div>
        <Dock />
      </main>
    )
  }

  return (
    <main style={{ minHeight: '100dvh', background: 'var(--system-bg)', paddingBottom: '96px' }}>
      <div className={`content-fade-in${wide ? ' gw-page pay-page' : ''}`} style={wide ? undefined : { padding: '16px' }}>
        {!(wide && stage === 'scan') && <><span className="section-eyebrow">{t('m.sp.eyebrow')}</span>
        <h1 style={{ fontSize: '28px', fontWeight: 800, letterSpacing: '-0.02em', color: 'var(--label-primary)', marginBottom: '4px' }}>{t('m.sp.title')}</h1></>}
        {stage === 'scan' && !wide && <p style={{ fontSize: '14px', color: 'var(--label-secondary)', marginBottom: '14px' }}>{t('m.sp.sub')}</p>}

        {stage === 'scan' && !wide && (
          <>
            {scanError && <p role="alert" style={{ fontSize: '14px', color: 'var(--error)', marginBottom: '10px' }}>{scanError}</p>}
            <QrScanner key={scanKey} onCode={handleCode} active={tabActive} />
          </>
        )}
        {/* A big screen has no counter camera: hand Scan & Pay to the phone. */}
        {stage === 'scan' && wide && (
          <section className="pay-web">
            <div>
              <p className="wh-eyebrow">Scan &amp; Pay</p>
              <h2 className="pay-web-h">Paying happens at the counter, on your phone</h2>
              <p className="pay-web-sub">Scan the vendor’s ETA QR with your phone camera, check the amount, pay from your wallet. Points land straight away.</p>
              <ol className="pay-web-steps">
                <li><span>1</span>Open ETA on your phone</li>
                <li><span>2</span>Tap the red ETA button and scan the counter QR</li>
                <li><span>3</span>Pay from your wallet, get your receipt here too</li>
              </ol>
            </div>
            <HandoffCard job="pay" path="/pay" extra={<a href="#wallet" className="ui-btn quiet md">See my wallet</a>} stacked />
          </section>
        )}

        {stage === 'checking' && (
          <div className="empty-state" style={{ padding: '48px 0' }}>
            <Icon name="mapPin" size={32} style={{ color: 'var(--rum-text)' }} />
            <p>{t('m.scan.checking')}</p>
          </div>
        )}

        {stage === 'pay' && vendor && (
          <section aria-label={t('m.sp.payVendor', { name: vendor.name })} style={{ marginTop: '10px' }}>
            {/* The visit */}
            <div className="card" style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '12px', marginBottom: '12px', cursor: 'default' }}>
              <span style={{ width: '56px', height: '56px', borderRadius: '12px', overflow: 'hidden', flexShrink: 0, background: 'var(--system-bg-secondary)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--label-tertiary)' }}>
                {vendor.image ? <Img src={vendor.image} alt="" width={112} height={112} sizes="56px" /> : <Icon name="marketplace" size={20} />}
              </span>
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ display: 'block', fontSize: '17px', fontWeight: 700, color: 'var(--label-primary)' }}>{vendor.name}</span>
                {visit ? (
                  <span className="num-font" style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '14px', fontWeight: 600, color: 'var(--success)' }}>
                    <Icon name="check" size={13} /> {visit.firstDiscovery ? t('m.checkin.firstTime', { points: visit.pointsAwarded }) : t('m.checkin.done', { points: visit.pointsAwarded })}
                  </span>
                ) : visitNote ? (
                  <span style={{ display: 'block', fontSize: '13px', color: 'var(--label-secondary)' }}>{visitNote}</span>
                ) : null}
              </span>
            </div>
            {visit && visit.unlockedRewards.length > 0 && (
              <Link href="/rewards" className="card" style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '12px 14px', textDecoration: 'none', marginBottom: '12px', border: '1.5px solid var(--gold)' }}>
                <Icon name="gift" size={20} style={{ color: 'var(--rum-text)' }} />
                <span style={{ flex: 1 }}>
                  <span style={{ display: 'block', fontSize: '13px', color: 'var(--label-secondary)' }}>{t('m.scan.unlocked')}</span>
                  <span style={{ display: 'block', fontSize: '15px', fontWeight: 700, color: 'var(--label-primary)' }}>{visit.unlockedRewards.map(r => r.name).join(', ')}</span>
                </span>
                <Icon name="chevronRight" size={14} style={{ color: 'var(--label-tertiary)' }} />
              </Link>
            )}

            {visit?.explore && (visit.explore.quests.length > 0 || visit.explore.perks.length > 0) && (
              <Link href="/explore" className="card" style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '12px 14px', textDecoration: 'none', marginBottom: '12px', background: '#0E1220', color: 'white' }}>
                <Icon name="compass" size={20} style={{ color: 'var(--gold)' }} />
                <span style={{ flex: 1 }}>
                  {visit.explore.quests.map(q => (
                    <span key={q.title} style={{ display: 'block', fontSize: '14px', fontWeight: 700 }}>{q.completed ? t('m.ex.questDone', { title: q.title, badge: q.badgeName ?? '' }) : t('m.ex.checkpointHit', { title: q.title, n: q.reached, total: q.total })}</span>
                  ))}
                  {visit.explore.perks.map(p => (
                    <span key={p.code} style={{ display: 'block', fontSize: '14px', fontWeight: 700, color: 'var(--gold)' }}>{t('m.ex.perkUnlocked', { name: p.name })}</span>
                  ))}
                </span>
                <Icon name="chevronRight" size={14} style={{ color: 'rgba(255,255,255,0.6)' }} />
              </Link>
            )}

            {/* Amount */}
            <p style={{ fontSize: '13px', fontWeight: 700, color: 'var(--label-secondary)', marginBottom: '6px' }}>{t('m.sp.amount')}</p>
            {bill ? (
              <div className="card" style={{ padding: '14px', marginBottom: '16px', cursor: 'default', textAlign: 'center' }}>
                <span className="num-font" aria-live="polite" style={{ fontSize: '36px', fontWeight: 700, color: 'var(--label-primary)' }}><Price usd={bill.amountCents / 100} /></span>
                <p style={{ fontSize: '12px', color: 'var(--label-secondary)' }}>Bill from {vendor.name}</p>
                {Array.isArray(bill.items) && (bill.items as Array<{ name: string; qty: number }>).map((i, n) => <p key={n} style={{ fontSize: '13px', color: 'var(--label-secondary)' }}>{i.qty} × {i.name}</p>)}
              </div>
            ) : (<>
            <div className="card" style={{ padding: '14px', marginBottom: '8px', cursor: 'default', textAlign: 'center' }}>
              <span className="num-font" aria-live="polite" style={{ fontSize: '36px', fontWeight: 700, color: entered ? 'var(--label-primary)' : 'var(--label-tertiary)' }}>{currency === 'JMD' ? 'J$' : '$'}{amount || '0'}</span>
              <p style={{ fontSize: '12px', color: 'var(--label-secondary)' }}>{t('m.sp.enterIn', { currency })}</p>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '6px', marginBottom: '16px' }}>
              {KEYS.map(k => (
                <button key={k} onClick={() => keypad(k)} aria-label={k === '⌫' ? t('m.sp.delete') : k} className="tappable" style={{ padding: '12px', borderRadius: '12px', background: 'var(--system-bg-secondary)', border: 'none', cursor: 'pointer', fontSize: '20px', fontWeight: 600, color: 'var(--label-primary)', fontFamily: 'inherit', minHeight: '48px' }}>{k}</button>
              ))}
            </div>
            </>)}

            {/* Tip */}
            <p style={{ fontSize: '13px', fontWeight: 700, color: 'var(--label-secondary)', marginBottom: '8px' }}>{t('m.pay.addTip')}</p>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '8px' }} role="group" aria-label={t('m.pay.addTip')}>
              <button className={`chip ${tipChoice === null ? 'active' : ''}`} aria-pressed={tipChoice === null} onClick={() => setTipChoice(null)}>{t('m.pay.noTip')}</button>
              {TIP_PRESETS.map(p => (
                <button key={p} className={`chip ${tipChoice === p ? 'active' : ''}`} aria-pressed={tipChoice === p} onClick={() => setTipChoice(p)}>{p}%</button>
              ))}
              <button className={`chip ${tipChoice === 'custom' ? 'active' : ''}`} aria-pressed={tipChoice === 'custom'} onClick={() => setTipChoice('custom')}>{t('m.pay.custom')}</button>
            </div>
            {tipChoice === 'custom' && (
              <input inputMode="decimal" value={customTip} onChange={e => setCustomTip(e.target.value.replace(/[^0-9.]/g, ''))} placeholder="0.00" aria-label={t('m.pay.customTip')} className="num-font" style={{ width: '100%', marginBottom: '8px', padding: '12px', borderRadius: '12px', border: '1px solid var(--separator)', background: 'var(--system-bg-elevated)', fontSize: '17px', color: 'var(--label-primary)', minHeight: '44px' }} />
            )}

            {/* How to pay */}
            <p style={{ fontSize: '13px', fontWeight: 700, color: 'var(--label-secondary)', margin: '12px 0 8px' }}>{t('m.sp.payWith')}</p>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '16px' }} role="radiogroup" aria-label={t('m.sp.payWith')}>
              <button role="radio" aria-checked={walletOk} disabled={!walletOk} className={`chip ${walletOk ? 'active' : ''}`}>
                <Icon name="wallet" size={14} /> {t('m.sp.wallet')} · <Price usd={balance} />
              </button>
              {SOON_RAILS.map(r => (
                <button key={r} role="radio" aria-checked={false} disabled className="chip" style={{ opacity: 0.45, flexDirection: 'column', alignItems: 'flex-start', gap: 0 }}>
                  <span>{r}</span>
                  <span style={{ fontSize: '11px', fontWeight: 600 }}>{t('m.soon')}</span>
                </button>
              ))}
            </div>

            <div className="card" style={{ padding: '12px 14px', marginBottom: '14px', cursor: 'default', display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '15px', color: 'var(--label-secondary)' }}>
              {tip > 0 && <span style={{ display: 'flex', justifyContent: 'space-between' }}>{t('m.pay.tip')} <Price usd={tip} style={{ fontWeight: 700, color: 'var(--label-primary)' }} /></span>}
              <span style={{ display: 'flex', justifyContent: 'space-between' }}>{t('m.book.total')} <Price usd={total} style={{ fontWeight: 700, color: 'var(--label-primary)' }} /></span>
              {walletOk && <span style={{ display: 'flex', justifyContent: 'space-between' }}>{t('m.sp.pointsEarned')} <span className="num-font" style={{ color: 'var(--rum-text)', fontWeight: 700 }}>+{Math.floor(base)}</span></span>}
            </div>
            {!payCode && <p role="status" style={{ fontSize: '13px', color: 'var(--label-secondary)', marginBottom: '8px' }}>To pay, scan the live QR on {vendor.name}’s screen.</p>}
            {payError && <p role="alert" style={{ fontSize: '13px', color: 'var(--error)', marginBottom: '8px' }}>{payError}</p>}
            <button className="btn btn-primary" style={{ width: '100%', minHeight: '52px', marginBottom: '8px' }} onClick={pay} disabled={paying || !base || !walletOk || !payCode}>
              {paying ? patois.loadingPayment : base ? <>{t('m.sp.payNow', { name: vendor.name })} · <Price usd={total} style={{ color: 'white' }} /></> : t('m.sp.enterAmount')}
            </button>
            {base > 0 && !walletOk && (paymentsLive && payCode
              ? <button className="btn btn-secondary" style={{ width: '100%', minHeight: '48px', marginBottom: '10px' }} onClick={topUpAndPay} disabled={paying}>Top up <Price usd={Math.max(0, Math.round((total - balance) * 100) / 100)} /> and pay</button>
              : <ComingSoon k="m.soon.payments" style={{ marginBottom: '10px' }} />)}
            {paymentsLive && payCode && base > 0 && (
              // Split at the table (Spec 4): each person pays their part from their own wallet.
              <button className="btn btn-secondary" style={{ width: '100%', minHeight: '48px', marginBottom: '10px' }} disabled={paying} onClick={async () => {
                setPayError(null)
                try {
                  const sp = await apiJson<{ id: string }>('/api/pay/split', { method: 'POST', body: { code: payCode, ...(bill ? {} : { totalCents: Math.round(base * 100) }) } })
                  router.push(`/pay/split/${sp.id}`)
                } catch (e) { setPayError(errorText(e)) }
              }}>Split the bill</button>
            )}
            <button className="btn btn-tertiary" style={{ width: '100%' }} onClick={reset}>{visit ? t('m.sp.done') : t('m.scan.again')}</button>
          </section>
        )}

        {/* Wallet */}
        {stage === 'scan' && (
          <div id="wallet" className="pay-wallet" style={{ marginTop: '28px' }}>
            <div className="card" style={{ padding: '18px 16px', marginBottom: '20px', cursor: 'default', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
              <span>
                <span style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: 'var(--label-secondary)' }}>{t('m.hub.balance')}</span>
                <Price usd={balance} style={{ fontSize: '30px', fontWeight: 700, color: 'var(--label-primary)' }} />
              </span>
              <Link href="/wallet" className="btn btn-secondary" style={{ minHeight: '40px', padding: '0 14px', display: 'inline-flex', alignItems: 'center', gap: '6px' }}><Icon name="wallet" size={18} /> Wallet</Link>
            </div>

            {heading(t('m.hub.activity'), t('m.hub.history'))}
            {txFailed ? <ErrorState compact onRetry={loadTransactions} /> : transactions === null ? (
              <div className="skeleton-card" style={{ height: '120px', marginBottom: '28px' }}><div className="skeleton-image" style={{ height: '100%' }} /></div>
            ) : transactions.length === 0 ? (
              <div className="empty-state" style={{ marginBottom: '20px' }}><Icon name="receipt" size={28} style={{ color: 'var(--label-tertiary)' }} /><p>{t('m.hub.noTransactions')}</p></div>
            ) : (
              <div className="card" style={{ padding: '4px 16px', marginBottom: '28px' }}>
                {transactions.map((tx, i) => (
                  <Link key={tx.id} href={`/receipt/${tx.id}`} style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '12px 0', textDecoration: 'none', borderBottom: i < transactions.length - 1 ? '0.5px solid var(--separator)' : 'none' }}>
                    <span style={{ width: '40px', height: '40px', borderRadius: '50%', background: 'var(--system-bg-secondary)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                      <Icon name={isCredit(tx.type) ? 'sparkle' : 'receipt'} size={18} style={{ color: 'var(--label-secondary)' }} />
                    </span>
                    <span style={{ flex: 1, minWidth: 0 }}>
                      <span style={{ display: 'block', fontSize: '15px', fontWeight: 600, color: 'var(--label-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{tx.vendor?.name || tx.description || t(`m.hub.tx.${tx.type}` as 'm.hub.tx.PAYMENT')}</span>
                      <span style={{ display: 'block', fontSize: '13px', color: 'var(--label-secondary)' }}>{new Date(tx.createdAt).toLocaleDateString(locale, { month: 'short', day: 'numeric' })}{tx.status !== 'COMPLETED' ? ` · ${t(`m.hub.txStatus.${tx.status}` as 'm.hub.txStatus.PENDING')}` : ''}</span>
                    </span>
                    <span style={{ fontSize: '15px', fontWeight: 700, color: isCredit(tx.type) ? 'var(--success)' : 'var(--label-secondary)' }}>
                      {isCredit(tx.type) ? '+' : '−'}<Price usd={Math.abs(tx.amount)} />
                    </span>
                    <Icon name="chevronRight" size={14} style={{ color: 'var(--label-tertiary)' }} />
                  </Link>
                ))}
              </div>
            )}

          </div>
        )}
      </div>

      <Dock />
    </main>
  )
}
