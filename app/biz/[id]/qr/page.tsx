'use client'

// Get paid · QR (redesign "ShowQR" and "Paid"): full screen, no tabs, so
// nothing gets tapped by mistake at the counter. The live code refreshes
// every 30 s; the screen asks for new payments every 2 seconds and turns to
// Paid with a sound the moment one lands, saying when the money arrives.
// ?bill= shows a bill's QR. Lock on QR keeps a guest from leaving it.
import { Suspense, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import QRCode from '@/components/QRCode'
import { errorText } from '@/lib/errors'
import Icon from '@/lib/icons'
import { Button, PaymentsSoon, useOnline } from '@/components/ui'
import { apiJson, jmClock, useBiz, useMoney } from '../../biz-ui'
import { chime, payoutDay, type Payment } from '../../today-lib'

function ShowQr({ id }: { id: string }) {
  const router = useRouter()
  const search = useSearchParams()
  const billId = search.get('bill')
  const billCents = Number(search.get('amount') ?? 0)
  const { biz } = useBiz()
  const money = useMoney()
  const online = useOnline()
  const [qr, setQr] = useState<{ code: string; refreshInSeconds: number; name: string } | null>(null)
  const [secs, setSecs] = useState(30)
  const [paid, setPaid] = useState<Payment | null>(null)
  const [locked, setLocked] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [soon, setSoon] = useState(false)
  const since = useRef<string>(new Date().toISOString())

  // Keep the screen on while the QR shows.
  useEffect(() => {
    let lock: { release: () => Promise<void> } | null = null
    const nav = navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } }
    nav.wakeLock?.request('screen').then(l => { lock = l }).catch(() => {})
    return () => { lock?.release().catch(() => {}) }
  }, [])

  // The live code: a new one every refreshInSeconds while it's on screen.
  useEffect(() => {
    if (paid) return
    let stop = false
    let timer: ReturnType<typeof setTimeout>
    const next = async () => {
      try {
        const q = await apiJson<{ code: string; refreshInSeconds: number; name: string }>(`/api/biz/${id}/qr${billId ? `?bill=${billId}` : ''}`)
        if (stop) return
        setQr(q); setSecs(q.refreshInSeconds); setError(null)
        timer = setTimeout(next, q.refreshInSeconds * 1000)
      } catch (e) {
        const err = e as { code?: string; status?: number }
        if (err.code === 'COMING_SOON') setSoon(true)
        else setError(errorText(e, 'en'))
        timer = setTimeout(next, 5000)
      }
    }
    next()
    return () => { stop = true; clearTimeout(timer) }
  }, [id, billId, paid])

  useEffect(() => {
    if (paid || !qr) return
    const t = setInterval(() => setSecs(s => (s <= 1 ? qr.refreshInSeconds : s - 1)), 1000)
    return () => clearInterval(t)
  }, [qr, paid])

  // A payment lands: ask every 2 seconds.
  useEffect(() => {
    if (paid) return
    const t = setInterval(async () => {
      if (!navigator.onLine) return
      try {
        const r = await apiJson<{ payments: Payment[]; at: string }>(`/api/biz/${id}/today?since=${encodeURIComponent(since.current)}`)
        since.current = r.at
        const p = r.payments.find(x => x.type === 'PAYMENT' && (!billId || x.billId === billId))
        if (p) { setPaid(p); chime('paid'); navigator.vibrate?.(200) }
      } catch { /* next tick */ }
    }, 2000)
    return () => clearInterval(t)
  }, [id, billId, paid])

  // Escape closes (unless locked).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !locked) router.push(`/biz/${id}`) }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [locked, id, router])

  if (paid) {
    return (
      <div className="biz-fs" style={{ background: 'var(--card)', color: 'var(--ink)' }} role="status" aria-live="assertive">
        <div className="biz-fs-in">
          <div style={{ flex: 1 }} />
          <div className="biz-pop" style={{ width: 120, height: 120, borderRadius: 60, background: 'var(--ok)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff' }}><Icon name="check" size={64} /></div>
          <p style={{ margin: '28px 0 6px', fontWeight: 700, fontSize: 17, letterSpacing: '.1em', textTransform: 'uppercase', color: 'var(--ok-ink)' }}>Paid</p>
          <p className="ui-num" style={{ margin: 0, fontSize: 68, lineHeight: 1 }}>{money(paid.amountCents)}</p>
          <p style={{ margin: '14px 0 0', fontSize: 20, fontWeight: 700 }}>{paid.guest}</p>
          <p className="ui-sub" style={{ fontSize: 16, marginTop: 4 }}>{jmClock(paid.at)}{paid.tipCents ? ` · includes ${money(paid.tipCents)} tip` : ''}</p>
          <div style={{ marginTop: 32, width: '100%', borderRadius: 16, background: 'var(--bg)', padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: 10 }}>
            {paid.staff && <div className="ui-between" style={{ fontSize: 16 }}><span className="ui-sub" style={{ fontSize: 16 }}>Taken by</span><span style={{ fontWeight: 600 }}>{paid.staff}</span></div>}
            <div className="ui-between" style={{ fontSize: 16 }}><span className="ui-sub" style={{ fontSize: 16 }}>Comes to you</span><span style={{ fontWeight: 600 }}>{payoutDay(paid.at)}</span></div>
          </div>
          <div style={{ flex: 1 }} />
          <div className="ui-stack tight" style={{ width: '100%' }}>
            <Button block size="xl" variant="quiet" href={`/biz/${id}`}>Done</Button>
            <Button block size="xl" onClick={() => { setPaid(null); since.current = new Date().toISOString(); if (billId) router.replace(`/biz/${id}/qr`) }}>Next guest</Button>
          </div>
        </div>
      </div>
    )
  }

  if (soon) {
    return <div className="biz-fs" style={{ background: 'var(--bg)' }}><div className="biz-fs-in" style={{ justifyContent: 'center' }}><PaymentsSoon what="Get paid" /><Button variant="quiet" href={`/biz/${id}`}>Back to Today</Button></div></div>
  }

  return (
    <div className="biz-fs" style={{ background: '#B82010', color: '#fff' }}>
      <div className="biz-fs-in">
        <div className="ui-between" style={{ width: '100%', height: 44 }}>
          {locked ? <span /> : <Link href={`/biz/${id}`} aria-label="Close" className="ui-iconbtn" style={{ background: '#8B1A0A', color: '#fff' }}><Icon name="close" size={20} /></Link>}
          <span style={{ fontSize: 14, fontWeight: 700, color: '#FFD1CA' }}>{online ? 'Screen stays on' : 'No signal · the code needs signal'}</span>
        </div>
        <p style={{ margin: '26px 0 4px', fontSize: 15, fontWeight: 700, letterSpacing: '.08em', textTransform: 'uppercase' }}>{billId ? 'Pay the bill' : 'Pay'}</p>
        <h1 style={{ margin: 0, fontWeight: 700, fontSize: 30, textAlign: 'center' }}>{qr?.name ?? biz?.name ?? ''}</h1>
        <p style={{ margin: '8px 0 24px', fontSize: 16, color: '#FFE3DE', textAlign: 'center' }}>{billId && billCents ? `Bill ${money(billCents)} · the table can split it` : 'Open the ETA app and scan'}</p>
        <div style={{ width: 300, height: 300, borderRadius: 28, background: '#fff', padding: 12, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          {qr ? <QRCode value={qr.code} size={276} label={`Pay ${qr.name} with ETA`} /> : <span style={{ color: '#000' }}>{error ?? 'Loading the code…'}</span>}
        </div>
        <div style={{ marginTop: 22, display: 'flex', alignItems: 'center', gap: 10 }}>
          <div style={{ width: 34, height: 34, borderRadius: 17, background: `conic-gradient(#FFB800 0 ${Math.round((secs / (qr?.refreshInSeconds ?? 30)) * 360)}deg, #8B1A0A 0 360deg)`, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><div style={{ width: 24, height: 24, borderRadius: 12, background: '#B82010' }} /></div>
          <span style={{ fontSize: 15, fontWeight: 700, color: '#FFE3DE' }}>New code in {secs} s</span>
        </div>
        {error && <p role="alert" style={{ marginTop: 10, fontWeight: 600 }}>{error}</p>}
        <div style={{ flex: 1, minHeight: 24 }} />
        <div style={{ width: '100%', borderRadius: 18, background: '#8B1A0A', padding: '14px 16px', display: 'flex', alignItems: 'center', gap: 12 }}>
          <span className="ui-live" aria-hidden="true" />
          <span style={{ display: 'flex', flexDirection: 'column' }}><b>Waiting for a payment</b><span style={{ fontSize: 14, color: '#FFD1CA' }}>{billId ? 'Each person pays their share on their phone' : 'The guest types the amount and pays'}</span></span>
        </div>
        {!locked ? (
          <div className="ui-hstack" style={{ marginTop: 14, gap: 18 }}>
            {!billId && <Link href={`/biz/${id}/bill`} className="tap" style={{ color: '#fff', fontWeight: 700, fontSize: 16 }}>Make a bill instead</Link>}
            <button type="button" className="tap" onClick={() => setLocked(true)} style={{ background: 'none', border: 0, color: '#FFD1CA', fontWeight: 700, fontSize: 16, cursor: 'pointer' }}>Lock on QR</button>
          </div>
        ) : (
          <button type="button" aria-label="Unlock (hold 3 seconds)" onContextMenu={e => e.preventDefault()}
            onPointerDown={e => { const t = setTimeout(() => setLocked(false), 3000); e.currentTarget.onpointerup = () => clearTimeout(t); e.currentTarget.onpointerleave = () => clearTimeout(t) }}
            style={{ marginTop: 14, opacity: 0.4, background: 'none', border: '1px solid #fff', color: '#fff', borderRadius: 10, padding: '8px 12px', font: '600 13px var(--font-ui)' }}>Hold 3 s to unlock</button>
        )}
      </div>
    </div>
  )
}

export default function QrPage({ params }: { params: { id: string } }) {
  return <Suspense><ShowQr id={params.id} /></Suspense>
}
