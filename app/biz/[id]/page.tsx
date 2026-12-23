'use client'

// Today (Spec 7): everything that happens at the counter, in the order it's
// needed. Show QR (live code, refreshed every 30 s) and Make a bill at the
// top; a payment turns the screen green with a sound the moment it lands
// (the screen asks every 2 seconds); then requests waiting for an answer,
// today's bookings and tonight's events. With PAYMENTS_LIVE off the pay
// buttons say "Coming soon".
import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import QRCode from '@/components/QRCode'
import { getCurrentUser } from '@/lib/auth-client'
import { errorText } from '@/lib/errors'
import { apiJson, clock, field, money, STATE_TEXT, type Business } from '../biz-client'
import { offlineCheck, type TodayRow } from '@/lib/booking-offline'

interface Payment { id: string; type: 'PAYMENT' | 'REFUND'; amountCents: number; tipCents: number; guest: string; at: string; staff: string; refundOfId: string | null }
interface Row { id: string; code?: string | null; name: string; partySize: number; date: string; time: string | null; status: string; priority?: boolean; paid?: string; note?: string | null; tier?: string; proof?: TodayRow['proof']; dueCents?: number; paidCents?: number }
type Check = { valid: true; status: TodayRow['proof']; paidCents: number; dueCents: number; name: string; offline?: boolean } | { valid: false; message: string; offline?: boolean }
interface Today { at: string; state: string; closedToday: boolean; paymentsLive: boolean; payments: Payment[]; requests: Row[]; bookings: Row[]; reservations: Row[]; events: Array<{ id: string; title: string; startAt: string; sold: number; checkedIn: number }> }

function chime() {
  try {
    const ctx = new AudioContext()
    ;[880, 1320].forEach((f, i) => {
      const o = ctx.createOscillator(); const g = ctx.createGain()
      o.frequency.value = f; o.connect(g); g.connect(ctx.destination)
      g.gain.setValueAtTime(0.2, ctx.currentTime + i * 0.15); g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.15 + 0.3)
      o.start(ctx.currentTime + i * 0.15); o.stop(ctx.currentTime + i * 0.15 + 0.3)
    })
  } catch { /* no sound */ }
}

export default function TodayScreen({ params }: { params: { id: string } }) {
  const router = useRouter()
  const [biz, setBiz] = useState<Business | null>(null)
  const [today, setToday] = useState<Today | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [qr, setQr] = useState<{ code: string; refreshInSeconds: number; name: string } | null>(null)
  const [showQr, setShowQr] = useState(false)
  const [locked, setLocked] = useState(false)
  const [bill, setBill] = useState<{ id: string; amountCents: number } | null>(null)
  const [billAmount, setBillAmount] = useState('')
  const [flash, setFlash] = useState<Payment | null>(null)
  const [check, setCheck] = useState<Check | null>(null)
  const [codeInput, setCodeInput] = useState('')
  const since = useRef<string | null>(null)
  const seen = useRef<Set<string>>(new Set())

  const load = useCallback(async () => {
    const [b, t] = await Promise.all([apiJson<{ business: Business }>(`/api/biz/${params.id}`), apiJson<Today>(`/api/biz/${params.id}/today`)])
    setBiz(b.business); setToday(t)
    // Kept on the phone for the door check with no signal (Spec 3).
    try { localStorage.setItem(`eta_biz_today_${params.id}`, JSON.stringify(t)) } catch { /* full */ }
    since.current = t.at
    t.payments.forEach(p => seen.current.add(p.id))
  }, [params.id])

  useEffect(() => {
    if (!getCurrentUser()) { router.replace(`/login?next=/biz/${params.id}`); return }
    load().catch(e => setError(errorText(e, 'en')))
  }, [load, params.id, router])

  // New payments: ask every 2 seconds.
  useEffect(() => {
    if (!today) return
    const timer = setInterval(async () => {
      if (!since.current || !navigator.onLine) return
      try {
        const r = await apiJson<{ payments: Payment[]; at: string }>(`/api/biz/${params.id}/today?since=${encodeURIComponent(since.current)}`)
        const fresh = r.payments.filter(p => !seen.current.has(p.id))
        since.current = r.at
        if (!fresh.length) return
        fresh.forEach(p => seen.current.add(p.id))
        setToday(t => t ? { ...t, payments: [...fresh, ...t.payments] } : t)
        const paid = fresh.find(p => p.type === 'PAYMENT')
        if (paid) {
          setFlash(paid); chime(); navigator.vibrate?.(200)
          setTimeout(() => setFlash(f => (f?.id === paid.id ? null : f)), 6000)
          if (bill) { setBill(null); setShowQr(false) }
        }
      } catch { /* next tick */ }
    }, 2000)
    return () => clearInterval(timer)
  }, [today, params.id, bill])

  // The live code: a new one every refreshInSeconds while it's on screen.
  useEffect(() => {
    if (!showQr) return
    let stop = false
    let timer: ReturnType<typeof setTimeout>
    const next = async () => {
      try {
        const q = await apiJson<{ code: string; refreshInSeconds: number; name: string }>(`/api/biz/${params.id}/qr${bill ? `?bill=${bill.id}` : ''}`)
        if (stop) return
        setQr(q)
        timer = setTimeout(next, q.refreshInSeconds * 1000)
      } catch (e) { setError(errorText(e, 'en')); setShowQr(false) }
    }
    next()
    return () => { stop = true; clearTimeout(timer) }
  }, [showQr, bill, params.id])

  const makeBill = async () => {
    const cents = Math.round(parseFloat(billAmount) * 100)
    if (!cents) return
    try {
      const r = await apiJson<{ bill: { id: string; amountCents: number } }>(`/api/biz/${params.id}/bills`, { body: { amountCents: cents } })
      setBill(r.bill); setBillAmount(''); setShowQr(true)
    } catch (e) { setError(errorText(e, 'en')) }
  }
  const answer = async (row: Row, action: 'confirm' | 'decline' | 'suggest' | 'arrived' | 'no_show', suggestedTime?: string) => {
    try { await apiJson(`/api/vendor-app/vendors/${params.id}/bookings/${row.id}`, { body: { action, ...(suggestedTime ? { suggestedTime } : {}) } }); await load() } catch (e) { setError(errorText(e, 'en')) }
  }
  const suggest = (row: Row) => {
    const t = window.prompt('Suggest another time (Jamaica time, HH:MM)', row.time ?? '19:00')
    if (!t || !/^\d{1,2}:\d{2}$/.test(t)) return
    const day = new Date(row.date).toLocaleDateString('en-CA', { timeZone: 'America/Jamaica' })
    void answer(row, 'suggest', new Date(`${day}T${t.padStart(5, '0')}:00-05:00`).toISOString())
  }
  // Proof of payment: scan / type the code / tap the name. Live from ETA; from the phone's copy with no signal.
  const checkBooking = async (input: { code?: string; bookingId?: string }) => {
    try {
      setCheck(await apiJson<Check>(`/api/biz/${params.id}/bookings/check`, { body: input }))
      await load().catch(() => {})
    } catch {
      const cached = (() => { try { return JSON.parse(localStorage.getItem(`eta_biz_today_${params.id}`) || 'null') as Today | null } catch { return null } })()
      setCheck(offlineCheck((cached?.bookings ?? []) as unknown as TodayRow[], input) as Check)
    }
  }
  const toggleClosed = async () => {
    if (!today) return
    try { const r = await apiJson<{ closedToday: boolean }>(`/api/biz/${params.id}/closed-today`, { body: { closed: !today.closedToday } }); setToday({ ...today, closedToday: r.closedToday }) } catch (e) { setError(errorText(e, 'en')) }
  }
  const can = (p: string) => Boolean(biz?.permissions.includes(p))

  if (showQr && qr) {
    return (
      <div style={{ position: 'fixed', inset: 0, zIndex: 60, background: flash ? '#0B6E2E' : '#0F0E0C', color: '#fff', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: 24, transition: 'background .3s' }}>
        {flash ? (
          <div role="status" aria-live="assertive" style={{ textAlign: 'center' }}>
            <div style={{ fontSize: 44, fontWeight: 800 }}>{money(flash.amountCents)} paid</div>
            <div style={{ fontSize: 20, marginTop: 8 }}>{flash.guest} · {clock(flash.at)}</div>
          </div>
        ) : (
          <>
            <div style={{ fontSize: 22, fontWeight: 800, marginBottom: 6 }}>{qr.name}</div>
            {bill && <div style={{ fontSize: 18, marginBottom: 12 }}>Bill {money(bill.amountCents)}</div>}
            <QRCode value={qr.code} size={280} label={`Pay ${qr.name} with ETA`} />
            <p style={{ marginTop: 14, opacity: 0.8 }}>Scan with the ETA app to pay</p>
          </>
        )}
        {!locked && (
          <div style={{ position: 'absolute', bottom: 28, display: 'flex', gap: 10 }}>
            <button className="btn" onClick={() => { setShowQr(false); setBill(null) }}>Close</button>
            <button className="btn" onClick={() => setLocked(true)}>Lock on QR</button>
          </div>
        )}
        {locked && <button aria-label="Unlock (hold)" onContextMenu={e => e.preventDefault()} onPointerDown={e => { const t = setTimeout(() => setLocked(false), 3000); e.currentTarget.onpointerup = () => clearTimeout(t) }} style={{ position: 'absolute', bottom: 20, right: 20, opacity: 0.25, background: 'none', border: '1px solid #fff', color: '#fff', borderRadius: 8, padding: '6px 10px' }}>Hold 3 s to unlock</button>}
      </div>
    )
  }

  return (
    <main>
      <Link href="/biz" style={{ color: 'var(--rum-text)', fontWeight: 600 }}>‹ Businesses</Link>
      <h1 style={{ fontSize: 26, fontWeight: 800, margin: '8px 0 2px' }}>{biz?.name ?? 'Today'}</h1>
      {biz && <p style={{ fontSize: 13, color: 'var(--label-secondary)', marginBottom: 12 }}>{STATE_TEXT[biz.state]}{biz.stateReason ? ` · ${biz.stateReason}` : ''}</p>}
      {error && <p role="alert" style={{ color: 'var(--error)', marginBottom: 8 }}>{error}</p>}

      {can('take_payments') && today && (
        <section className="card" style={{ padding: 16, marginBottom: 16 }}>
          {today.paymentsLive ? (
            <>
              <button className="btn btn-primary" style={{ width: '100%', minHeight: 64, fontSize: 20 }} disabled={biz?.state !== 'LIVE'} onClick={() => setShowQr(true)}>Show QR</button>
              <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                <input style={field} inputMode="decimal" placeholder="Bill amount (US$)" value={billAmount} onChange={e => setBillAmount(e.target.value.replace(/[^0-9.]/g, ''))} />
                <button className="btn" onClick={makeBill} disabled={!billAmount || biz?.state !== 'LIVE'}>Make a bill</button>
              </div>
              {biz?.state !== 'LIVE' && <p style={{ fontSize: 13, color: 'var(--label-secondary)', marginTop: 8 }}>Guests can pay once your business is live.</p>}
            </>
          ) : (
            <button className="btn" style={{ width: '100%', minHeight: 64, opacity: 0.5 }} disabled>Show QR · Coming soon</button>
          )}
          {flash && <div role="status" style={{ marginTop: 12, padding: 12, borderRadius: 12, background: '#0B6E2E', color: '#fff', fontWeight: 700 }}>{money(flash.amountCents)} paid · {flash.guest} · {clock(flash.at)}</div>}
        </section>
      )}

      {can('edit_listing') && today && (
        <label className="card" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: 16, marginBottom: 16 }}>
          <span><strong>Closed today</strong><br /><span style={{ fontSize: 13, color: 'var(--label-secondary)' }}>Hides you from Near you now and pauses new bookings until midnight.</span></span>
          <input type="checkbox" checked={today.closedToday} onChange={toggleClosed} style={{ width: 28, height: 28 }} />
        </label>
      )}

      {today && today.requests.length > 0 && (
        <section style={{ marginBottom: 16 }}>
          <h2 style={{ fontSize: 17, fontWeight: 700, marginBottom: 8 }}>Waiting for your answer</h2>
          {today.requests.map(r => (
            <div key={r.id} className="card" style={{ padding: 14, marginBottom: 8 }}>
              <div style={{ fontWeight: 700 }}>{r.name} · {r.partySize} {r.partySize === 1 ? 'person' : 'people'}{r.priority ? ' · priority' : ''}</div>
              <div style={{ fontSize: 13, color: 'var(--label-secondary)' }}>{new Date(r.date).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'America/Jamaica' })}{r.time ? ` · ${r.time}` : ''}</div>
              <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                <button className="btn btn-primary" onClick={() => answer(r, 'confirm')}>Accept</button>
                <button className="btn" onClick={() => answer(r, 'decline')}>Decline</button>
                <button className="btn" onClick={() => suggest(r)}>Suggest another time</button>
              </div>
            </div>
          ))}
        </section>
      )}

      {today && (
        <section style={{ marginBottom: 16 }}>
          <h2 style={{ fontSize: 17, fontWeight: 700, marginBottom: 8 }}>Today’s bookings</h2>
          {can('bookings') && (
            <form onSubmit={e => { e.preventDefault(); if (codeInput.trim()) void checkBooking({ code: codeInput.trim() }) }} style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
              <input aria-label="Booking code" value={codeInput} onChange={e => setCodeInput(e.target.value.toUpperCase())} placeholder="Booking code (6 letters)" autoCapitalize="characters" style={field} />
              <button className="btn btn-primary" type="submit">Check</button>
            </form>
          )}
          {check && (
            <div role="status" onClick={() => setCheck(null)} style={{ padding: 18, borderRadius: 14, marginBottom: 10, color: '#fff', fontWeight: 800, fontSize: 22, background: !check.valid ? '#B3261E' : check.dueCents > 0 ? '#B26A00' : '#0B6E2E' }}>
              {!check.valid ? check.message
                : check.dueCents > 0 ? `Collect ${money(check.dueCents)} · ${check.name}`
                : check.status === 'FREE' ? `Booked · ${check.name}` : `PAID · ${money(check.paidCents)} · ${check.name}`}
              {check.offline && <div style={{ fontSize: 13, fontWeight: 500 }}>No signal: from the list on this phone</div>}
            </div>
          )}
          {[...today.bookings, ...today.reservations].length === 0 && <p style={{ color: 'var(--label-secondary)', fontSize: 14 }}>No bookings today yet.</p>}
          {[...today.bookings, ...today.reservations].map(r => (
            <div key={r.id} className="card" style={{ padding: 12, marginBottom: 6 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                <button className="btn-link" style={{ textAlign: 'left', background: 'none', border: 0, padding: 0 }} onClick={() => checkBooking({ bookingId: r.id })}>
                  <strong>{r.time ?? clock(r.date)}</strong> · {r.name} · {r.partySize}{r.tier && r.tier !== 'VISITOR' ? ` · ${r.tier.toLowerCase()}` : ''}{r.note ? ` · “${r.note}”` : ''}
                </button>
                <span style={{ fontSize: 13, color: 'var(--label-secondary)' }}>{r.status === 'COMPLETED' ? 'Here ✓' : r.status === 'NO_SHOW' ? 'No-show' : r.paid ?? r.status.toLowerCase()}</span>
              </div>
              {r.status === 'CONFIRMED' && can('bookings') && (
                <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                  <button className="btn btn-primary" onClick={() => answer(r, 'arrived')}>Here</button>
                  {Date.parse(r.date) <= Date.now() && <button className="btn" onClick={() => answer(r, 'no_show')}>No-show</button>}
                </div>
              )}
            </div>
          ))}
        </section>
      )}

      {today && today.events.length > 0 && (
        <section style={{ marginBottom: 16 }}>
          <h2 style={{ fontSize: 17, fontWeight: 700, marginBottom: 8 }}>Events tonight</h2>
          {today.events.map(e => (
            <div key={e.id} className="card" style={{ padding: 12, marginBottom: 6, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <span>
                <strong>{e.title}</strong> · {clock(e.startAt)}<br />
                <span style={{ fontSize: 13, color: 'var(--label-secondary)' }}>{e.sold} sold · {e.checkedIn} checked in</span>
              </span>
              {can('door') && <Link className="btn btn-primary" href={`/biz/${params.id}/events/${e.id}/door`}>Door mode</Link>}
            </div>
          ))}
        </section>
      )}

      {today && can('take_payments') && (
        <section style={{ marginBottom: 16 }}>
          <h2 style={{ fontSize: 17, fontWeight: 700, marginBottom: 8 }}>Today’s payments</h2>
          {today.payments.length === 0 && <p style={{ color: 'var(--label-secondary)', fontSize: 14 }}>None yet today.</p>}
          {today.payments.map(p => (
            <div key={p.id} className="card" style={{ padding: 12, marginBottom: 6, display: 'flex', justifyContent: 'space-between' }}>
              <span>{clock(p.at)} · {p.guest}{p.staff ? ` · by ${p.staff}` : ''}</span>
              <strong style={{ color: p.type === 'REFUND' ? 'var(--error)' : 'inherit' }}>{p.type === 'REFUND' ? '−' : ''}{money(p.amountCents)}</strong>
            </div>
          ))}
        </section>
      )}

      <nav style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 20 }}>
        {can('edit_listing') && <Link className="btn" href={`/biz/${params.id}/listing`}>Listing</Link>}
        {(can('edit_listing') || can('door')) && <Link className="btn" href={`/biz/${params.id}/events`}>Events</Link>}
        {can('see_money') && <Link className="btn" href={`/biz/${params.id}/money`}>Money</Link>}
        {can('owner') && <Link className="btn" href={`/biz/${params.id}/team`}>Team, bank and agreement</Link>}
      </nav>
    </main>
  )
}
