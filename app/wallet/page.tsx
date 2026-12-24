// app/wallet/page.tsx — the ETA Wallet (Spec 1): balance (card money and ETA
// credit), top up by card (US$100 / $250 / $500 or any amount from $10, with
// the small "Card processing" line), Keep my balance, Refund my balance, and
// the latest refund ("Refund sent" with its date). Until payments are switched
// on, the buttons show "Coming soon".
'use client'

import { Suspense, useCallback, useEffect, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import Icon from '@/lib/icons'
import { Button, Card, Chip, ErrorBox, HandoffCard, SignedOutCard, Skeleton, useMe, useWide } from '@/components/ui'
import Price from '@/components/Price'
import BackButton from '@/components/BackButton'
import ComingSoon from '@/components/ComingSoon'
import ErrorState from '@/components/ErrorState'
import { apiJson } from '@/lib/api-client'
import { apiWith, confirmItsYou } from '@/lib/step-up-client'

interface WalletView {
  balanceCents: number
  cardCents: number
  creditCents: number
  heldBackCents: number
  keepBalance: boolean
  topUpsPausedUntil: string | null
  paymentsLive: boolean
  limits: { minTopUpCents: number; quickTopUpCents: number[]; maxBalanceCents: number; maxTopUpsPerDayCents: number }
  cardProcessing: { label: string; bps: number; quick: Array<{ amountCents: number; feeCents: number }> }
  lastRefund: { cents: number; status: string; at: string; note: string } | null
  pendingTopUps: Array<{ id: string; amountCents: number; status: string; at: string }>
}

interface Tx { id: string; amount: number; type: 'PAYMENT' | 'REWARD' | 'TOPUP' | 'TRANSFER' | 'REFUND'; status: string; createdAt: string; vendor?: { name: string } | null; description?: string | null }

const RESULT: Record<string, string> = {
  confirmed: 'Top-up confirmed. It’s in your wallet.',
  declined: 'The card was declined. Nothing was added. Try another card.',
  failed_3ds: 'Your bank didn’t confirm it (3D Secure). Nothing was added.',
  review: 'WiPay confirmed a different amount. ETA is checking it; nothing was added yet.',
  duplicate: 'Already added.',
  invalid: 'That confirmation didn’t come from WiPay. Nothing was added.',
}

function WalletScreen() {
  const params = useSearchParams()
  const [view, setView] = useState<WalletView | null>(null)
  const [failed, setFailed] = useState(false)
  const [custom, setCustom] = useState('')
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const wide = useWide()
  const router = useRouter()
  const { me, ready: meReady } = useMe()
  const [pick, setPick] = useState<number | 'other'>(25000)
  const [txs, setTxs] = useState<Tx[] | null>(null)
  const [kind, setKind] = useState<'all' | 'pay' | 'top' | 'ref'>('all')

  // On phones the wallet lives on Scan & Pay, as before.
  useEffect(() => {
    if (!window.matchMedia('(min-width: 900px)').matches) router.replace(`/pay${window.location.search}`)
  }, [router])
  useEffect(() => {
    if (!wide) return
    apiJson<Tx[]>('/api/transactions').then(d => setTxs(Array.isArray(d) ? d : [])).catch(() => setTxs([]))
  }, [wide])

  const load = useCallback(async () => {
    setFailed(false)
    try { setView(await apiJson<WalletView>('/api/wallet')) } catch { setFailed(true) }
  }, [])
  useEffect(() => { load() }, [load])
  useEffect(() => {
    const r = params.get('topup')
    if (r) setNote(params.get('payAgain') ? 'Your top-up landed, but the payment wasn’t made. Scan the vendor’s code to pay again.' : params.get('paid') ? 'Topped up and paid.' : RESULT[r] ?? null)
  }, [params])

  const topUp = async (amountCents: number) => {
    setBusy(true)
    setNote(null)
    try {
      const r = await apiJson<{ checkoutUrl: string | null }>('/api/wallet/topups', { method: 'POST', body: { amountCents, requestKey: `top-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}` } })
      if (r.checkoutUrl) window.location.href = r.checkoutUrl
    } catch (e) {
      setNote(e instanceof Error ? e.message : 'That didn’t work. Try again.')
    } finally {
      setBusy(false)
    }
  }

  const keep = async (on: boolean) => {
    setBusy(true)
    try { await apiJson('/api/wallet/keep', { method: 'POST', body: { keep: on } }); await load() } finally { setBusy(false) }
  }

  const refund = async () => {
    const headers = await confirmItsYou('refund_balance')
    if (!headers) return
    setBusy(true)
    try {
      const r = await apiWith<{ status: string; refundedCents: number; heldCents: number }>('/api/wallet/refund-balance', headers, { method: 'POST' })
      setNote(r.status === 'SENT' ? 'Refund sent. Your bank usually takes a few working days to show it.' : r.status === 'HELD' ? 'Some of your balance is held back until an open booking or problem closes.' : 'Nothing to refund.')
      await load()
    } catch (e) {
      setNote(e instanceof Error ? e.message : 'That didn’t work. Try again.')
    } finally {
      setBusy(false)
    }
  }

  const fee = (cents: number) => view ? Math.round((cents * view.cardProcessing.bps) / 10000) : 0
  const customCents = Math.round((parseFloat(custom) || 0) * 100)

  if (wide) {
    if (meReady && !me) return <main className="xe"><div className="gw-page"><h1 className="xe-h1">Wallet</h1><SignedOutCard icon="wallet" title="Log in to see your wallet" text="Sign in to view your balance, top up and see what you paid. You come straight back here." /></div></main>
    const pickCents = pick === 'other' ? customCents : pick
    const paused = Boolean(view?.topUpsPausedUntil && Date.parse(view.topUpsPausedUntil) > Date.now())
    const credit = (t: Tx['type']) => t === 'REWARD' || t === 'TOPUP' || t === 'REFUND'
    const shown = (txs ?? []).filter(t => kind === 'all' || (kind === 'pay' && (t.type === 'PAYMENT' || t.type === 'TRANSFER')) || (kind === 'top' && t.type === 'TOPUP') || (kind === 'ref' && t.type === 'REFUND'))
    const txIcon = (t: Tx) => t.type === 'TOPUP' ? 'wallet' : t.type === 'REWARD' ? 'star' : t.type === 'REFUND' ? 'receipt' : t.type === 'TRANSFER' ? 'user' : 'qr'
    const first = me?.name?.split(' ')[0]
    return (
      <main className="xe">
        <div className="gw-page">
          <h1 className="xe-h1">Wallet</h1>
          {note && <p role="status" className="ui-card tk-msg">{note}</p>}
          {failed ? <ErrorBox onRetry={load} /> : !view ? <Skeleton h={320} r={24} /> : (
            <>
              <div className="wl-top">
                <section className="wl-bal" aria-label="Balance">
                  <p className="gd-eyebrow">ETA Wallet{first ? ` · ${first}` : ''}</p>
                  <Price usd={view.balanceCents / 100} className="wl-big" />
                  <div className="wl-split">
                    <span><small>Card money</small><Price usd={view.cardCents / 100} /></span>
                    <span><small>ETA credit</small><Price usd={view.creditCents / 100} /></span>
                    {view.heldBackCents > 0 && <span><small>Held back</small><Price usd={view.heldBackCents / 100} /></span>}
                  </div>
                  <p className="wl-foot">{view.keepBalance ? 'You’re keeping your balance for next time.' : 'Leftover card money goes back to your card at 11:59 pm on your trip’s last day.'}{view.creditCents > 0 ? ' ETA credit is spent first and isn’t refunded to a card.' : ''}</p>
                </section>
                <Card pad className="wl-topup">
                  <h2 className="xe-h2" style={{ margin: 0 }}>Top up</h2>
                  {!view.paymentsLive ? <ComingSoon k="m.soon.payments" /> : paused ? (
                    <p role="alert" className="ui-small" style={{ color: 'var(--bad-ink)' }}>Top-ups are paused for 24 hours after three declined cards.</p>
                  ) : (
                    <>
                      <div className="wl-amts">
                        {view.cardProcessing.quick.map(q => <button key={q.amountCents} className={`wl-amt${pick === q.amountCents ? ' on' : ''}`} aria-pressed={pick === q.amountCents} onClick={() => setPick(q.amountCents)}><Price usd={q.amountCents / 100} /></button>)}
                        <button className={`wl-amt${pick === 'other' ? ' on' : ''}`} aria-pressed={pick === 'other'} onClick={() => setPick('other')}>Other</button>
                      </div>
                      {pick === 'other' && <input inputMode="decimal" aria-label="Another amount in US dollars" placeholder={`Any amount from $${view.limits.minTopUpCents / 100}`} value={custom} onChange={e => setCustom(e.target.value.replace(/[^0-9.]/g, ''))} className="ui-input" />}
                      <div className="tk-line"><span>Top up</span><b><Price usd={pickCents / 100} /></b></div>
                      {view.cardProcessing.bps > 0 && <div className="tk-line wl-dim"><span>{view.cardProcessing.label}</span><b><Price usd={fee(pickCents) / 100} /></b></div>}
                      <div className="tk-line tk-total"><span>Charged to your card</span><b><Price usd={(pickCents + fee(pickCents)) / 100} /></b></div>
                      <Button size="lg" disabled={busy || pickCents < view.limits.minTopUpCents} onClick={() => topUp(pickCents)}>Top up <Price usd={pickCents / 100} /></Button>
                      <p className="ui-small wl-c">Up to <Price usd={view.limits.maxBalanceCents / 100} /> in the wallet and <Price usd={view.limits.maxTopUpsPerDayCents / 100} /> of top-ups a day. Your bank confirms each top-up.</p>
                      {view.pendingTopUps.length > 0 && <p className="ui-small">Waiting for WiPay: {view.pendingTopUps.map(p => `$${(p.amountCents / 100).toFixed(2)}`).join(', ')}</p>}
                    </>
                  )}
                </Card>
              </div>
              <div className="xe-cols">
                <Card pad className="wl-hist">
                  <div className="wl-hist-head">
                    <h2 className="xe-h2" style={{ margin: 0 }}>History</h2>
                    <div className="ui-hstack">
                      {([['all', 'All'], ['pay', 'Payments'], ['top', 'Top ups'], ['ref', 'Refunds']] as const).map(([k, l]) => <Chip key={k} on={kind === k} onClick={() => setKind(k)}>{l}</Chip>)}
                    </div>
                  </div>
                  {txs === null ? <Skeleton h={180} /> : shown.length === 0 ? <p className="ui-small">Nothing here yet.</p> : shown.map(t => (
                    <Link key={t.id} href={`/receipt/${t.id}`} className="wl-tx">
                      <span className={`wl-tx-i ${credit(t.type) ? 'in' : 'out'}`}><Icon name={txIcon(t)} size={18} /></span>
                      <span className="tp-t"><b>{t.vendor?.name ?? t.description ?? (t.type === 'TOPUP' ? 'Top up' : t.type === 'REFUND' ? 'Refund' : t.type === 'REWARD' ? 'ETA credit' : 'Payment')}</b><small>{new Date(t.createdAt).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/Jamaica' })}{t.status !== 'COMPLETED' ? ` · ${t.status.toLowerCase()}` : ''}</small></span>
                      <b className={`wl-amtx${credit(t.type) ? ' in' : ''}`}>{credit(t.type) ? '+' : '−'}<Price usd={Math.abs(t.amount)} /></b>
                    </Link>
                  ))}
                </Card>
                <aside className="xe-side">
                  <Card pad className="tk-sec">
                    <b>When the trip ends</b>
                    <div role="radiogroup" aria-label="When the trip ends" className="tk-side" style={{ gap: 10 }}>
                      <button className={`wl-opt${!view.keepBalance ? ' on' : ''}`} role="radio" aria-checked={!view.keepBalance} disabled={busy} onClick={() => view.keepBalance && keep(false)}>
                        <span className="wl-dot" /><span className="tp-t"><b>Refund my balance</b><small>Back to your card at 11:59 pm on your trip’s last day</small></span>
                      </button>
                      <button className={`wl-opt${view.keepBalance ? ' on' : ''}`} role="radio" aria-checked={view.keepBalance} disabled={busy} onClick={() => !view.keepBalance && keep(true)}>
                        <span className="wl-dot" /><span className="tp-t"><b>Keep my balance</b><small>For my next trip to Jamaica</small></span>
                      </button>
                    </div>
                    {view.paymentsLive
                      ? <Button variant="outline" disabled={busy || view.cardCents <= 0} onClick={refund}>Refund it now</Button>
                      : <ComingSoon k="m.soon.payments" />}
                    {view.lastRefund && <p className="ui-small"><b>{view.lastRefund.status}</b> · <Price usd={view.lastRefund.cents / 100} /> on {new Date(view.lastRefund.at).toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'America/Jamaica' })}. {view.lastRefund.note}</p>}
                  </Card>
                  <HandoffCard job="pay" path="/pay" title="Pay a vendor" text="Scan & Pay is on your phone." stacked className="wl-hand" />
                </aside>
              </div>
            </>
          )}
        </div>
      </main>
    )
  }

  return (
    <main style={{ minHeight: '100dvh', background: 'var(--system-bg)', padding: '16px 16px 96px' }}>
      <BackButton />
      <h1 style={{ fontSize: '28px', fontWeight: 800, margin: '12px 0 16px', color: 'var(--label-primary)' }}>ETA Wallet</h1>
      {note && <p role="status" className="card" style={{ padding: '12px 14px', marginBottom: '14px', fontSize: '14px', cursor: 'default' }}>{note}</p>}
      {failed ? <ErrorState onRetry={load} /> : !view ? (
        <div className="skeleton-card" style={{ height: '160px' }}><div className="skeleton-image" style={{ height: '100%' }} /></div>
      ) : (
        <>
          <section className="card" style={{ padding: '18px 16px', marginBottom: '18px', cursor: 'default' }} aria-label="Balance">
            <span style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: 'var(--label-secondary)' }}>Balance</span>
            <Price usd={view.balanceCents / 100} style={{ fontSize: '34px', fontWeight: 800, color: 'var(--label-primary)' }} />
            {view.creditCents > 0 && <p style={{ fontSize: '13px', color: 'var(--label-secondary)', marginTop: '4px' }}>Includes <Price usd={view.creditCents / 100} /> ETA credit, spent first. Credit isn’t refunded to a card.</p>}
            {view.heldBackCents > 0 && <p style={{ fontSize: '13px', color: 'var(--label-secondary)', marginTop: '4px' }}><Price usd={view.heldBackCents / 100} /> is held back for an open booking or problem; it’s refunded as soon as that closes.</p>}
          </section>

          <section style={{ marginBottom: '22px' }} aria-label="Top up">
            <h2 style={{ fontSize: '17px', fontWeight: 700, marginBottom: '10px', color: 'var(--label-primary)' }}>Top up by card</h2>
            {!view.paymentsLive ? <ComingSoon k="m.soon.payments" /> : view.topUpsPausedUntil && Date.parse(view.topUpsPausedUntil) > Date.now() ? (
              <p role="alert" style={{ fontSize: '14px', color: 'var(--error)' }}>Top-ups are paused for 24 hours after three declined cards.</p>
            ) : (
              <>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px', marginBottom: '10px' }}>
                  {view.cardProcessing.quick.map(q => (
                    <button key={q.amountCents} className="btn btn-secondary" style={{ minHeight: '56px', flexDirection: 'column' }} disabled={busy} onClick={() => topUp(q.amountCents)}>
                      <Price usd={q.amountCents / 100} style={{ fontWeight: 700 }} />
                    </button>
                  ))}
                </div>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <input inputMode="decimal" aria-label="Another amount in US dollars" placeholder={`Any amount from $${view.limits.minTopUpCents / 100}`} value={custom} onChange={e => setCustom(e.target.value.replace(/[^0-9.]/g, ''))} className="num-font" style={{ flex: 1, padding: '12px', borderRadius: '12px', border: '1px solid var(--separator)', background: 'var(--system-bg-elevated)', fontSize: '17px', color: 'var(--label-primary)', minHeight: '48px' }} />
                  <button className="btn btn-primary" disabled={busy || customCents < view.limits.minTopUpCents} onClick={() => topUp(customCents)}>Top up</button>
                </div>
                {view.cardProcessing.bps > 0 && <p style={{ fontSize: '12px', color: 'var(--label-secondary)', marginTop: '6px' }}>{view.cardProcessing.label}: {(view.cardProcessing.bps / 100).toFixed(2)}% is added at checkout (on $100 you pay <Price usd={(10000 + fee(10000)) / 100} /> and get the full $100). Your bank confirms each top-up.</p>}
                <p style={{ fontSize: '12px', color: 'var(--label-secondary)', marginTop: '4px' }}>Up to <Price usd={view.limits.maxBalanceCents / 100} /> in the wallet and <Price usd={view.limits.maxTopUpsPerDayCents / 100} /> of top-ups a day.</p>
                {view.pendingTopUps.length > 0 && <p style={{ fontSize: '13px', color: 'var(--label-secondary)', marginTop: '8px' }}>Waiting for WiPay: {view.pendingTopUps.map(p => `$${(p.amountCents / 100).toFixed(2)}`).join(', ')}</p>}
              </>
            )}
          </section>

          <section className="card" style={{ padding: '14px 16px', marginBottom: '14px', cursor: 'default' }} aria-label="Getting money back">
            <h2 style={{ fontSize: '17px', fontWeight: 700, marginBottom: '6px', color: 'var(--label-primary)' }}>Getting money back</h2>
            <p style={{ fontSize: '14px', color: 'var(--label-secondary)', marginBottom: '10px' }}>
              {view.keepBalance ? 'You’re keeping your balance for next time. It stays here until you refund it.' : 'What’s left goes back to your card automatically at 11:59 pm on your trip’s last day, or as soon as a trip is cancelled.'}
            </p>
            <label style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '15px', marginBottom: '12px', minHeight: '44px' }}>
              <input type="checkbox" checked={view.keepBalance} disabled={busy} onChange={e => keep(e.target.checked)} style={{ width: '22px', height: '22px' }} />
              Keep my balance for next time
            </label>
            {view.paymentsLive
              ? <button className="btn btn-secondary" style={{ width: '100%' }} disabled={busy || view.cardCents <= 0} onClick={refund}>Refund my balance</button>
              : <ComingSoon k="m.soon.payments" />}
            {view.lastRefund && (
              <p style={{ fontSize: '13px', color: 'var(--label-secondary)', marginTop: '10px' }}>
                <strong>{view.lastRefund.status}</strong> · <Price usd={view.lastRefund.cents / 100} /> on {new Date(view.lastRefund.at).toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'America/Jamaica' })}. {view.lastRefund.note}
              </p>
            )}
          </section>
        </>
      )}
    </main>
  )
}

export default function WalletPage() {
  return <Suspense fallback={null}><WalletScreen /></Suspense>
}
