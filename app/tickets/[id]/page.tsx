// app/tickets/[id]/page.tsx — one ticket (Spec 5). The QR is fixed (from the
// moment of buying, fine for Apple and Google Wallet) or live: a new code
// every 30 seconds from 24 hours before the start, made on the phone from
// the ticket's secret, so it keeps working offline once loaded that day.
// Also: Verified 18+ with the holder's photo, the table, send it on, Sell
// back, and Get a refund when the rule (or a big change) allows it.
'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useParams } from 'next/navigation'
import QRCode from '@/components/QRCode'
import { HandoffCard, useWide } from '@/components/ui'
import BackButton from '@/components/BackButton'
import Price from '@/components/Price'
import { apiJson } from '@/lib/api-client'
import { confirmItsYou, apiWith } from '@/lib/step-up-client'
import { useErrorText } from '@/lib/i18n-client'
import { livePayload } from '@/lib/ticket-qr'

interface View {
  id: string; status: string; type: string; holder: string | null; priceCents: number; paidCents: number
  event: { id: string; title: string; venueName: string; startAt: string; endAt: string | null; qrMode: string }
  qr: null | { mode: 'FIXED'; payload: string; code: string } | { mode: 'LIVE'; secret: string; rotateSeconds: number } | { mode: 'LIVE'; availableAt: string }
  warning: string; verified18: boolean; verifiedPhotoUrl: string | null
  table: { id: string; name: string; owner: boolean } | null
  refundLine: string; sellBackAt: string | null
}

const cacheKey = (id: string) => `eta_ticket_${id}`

export default function TicketPage() {
  const { id } = useParams<{ id: string }>()
  const errorText = useErrorText()
  const [view, setView] = useState<View | null>(null)
  const wide = useWide()
  const [code, setCode] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [refund, setRefund] = useState<{ ok: boolean; reason: string; refundCents: number } | null>(null)
  const [sendTo, setSendTo] = useState('')
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    try {
      const v = await apiJson<View>(`/api/tickets/${id}`)
      setView(v)
      // Kept on the phone so the ticket (and a live code) works with no signal.
      try { localStorage.setItem(cacheKey(id), JSON.stringify(v)) } catch {}
      if (v.status === 'CONFIRMED') apiJson(`/api/tickets/${id}/cancel`).then(setRefund).catch(() => {})
    } catch (e) {
      const cached = typeof window !== 'undefined' ? localStorage.getItem(cacheKey(id)) : null
      if (cached) setView(JSON.parse(cached))
      else setMsg(errorText(e))
    }
  }, [id, errorText])
  useEffect(() => { load() }, [load])

  // Live QR: a fresh code every second's check (it changes every 30 seconds).
  useEffect(() => {
    const qr = view?.qr
    if (!qr) { setCode(null); return }
    if (qr.mode === 'FIXED') { setCode(qr.payload); return }
    if (!('secret' in qr)) { setCode(null); return }
    let stop = false
    const tick = async () => { const c = await livePayload(view!.id, qr.secret); if (!stop) setCode(c) }
    tick()
    const i = setInterval(tick, 1000)
    return () => { stop = true; clearInterval(i) }
  }, [view])

  const act = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true); setMsg(null)
    try { await fn(); setMsg(ok); await load() } catch (e) { setMsg(errorText(e)) } finally { setBusy(false) }
  }

  const send = async () => {
    const headers = await confirmItsYou('send_ticket')
    if (!headers) return
    await act(() => apiWith(`/api/tickets/${id}/send`, headers, { method: 'POST', body: { email: sendTo.trim() } }), 'Sent. Your old QR no longer works.')
  }

  if (!view) return <main style={{ padding: 16 }}><BackButton fallback="/bookings" />{msg && <p role="alert">{msg}</p>}</main>
  const start = new Date(view.event.startAt)
  const live = view.qr?.mode === 'LIVE'

  return (
    <main style={{ minHeight: '100dvh', background: 'var(--system-bg)', padding: '16px 16px 40px' }}>
      <BackButton fallback="/bookings" />
      <h1 style={{ fontSize: 24, fontWeight: 800, margin: '40px 0 4px' }}>{view.event.title}</h1>
      <p style={{ color: 'var(--label-secondary)', marginBottom: 16 }}>
        {start.toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/Jamaica' })} · {view.event.venueName}
      </p>

      <section className="card" style={{ padding: 16, textAlign: 'center', marginBottom: 12 }}>
        <p style={{ fontWeight: 700, fontSize: 18 }}>{view.holder} · {view.type}</p>
        {view.verified18 && (
          <p style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, margin: '8px 0', fontWeight: 700, color: 'var(--rum)' }}>
            {view.verifiedPhotoUrl && <img src={view.verifiedPhotoUrl} alt="" width={36} height={36} style={{ borderRadius: 18, objectFit: 'cover' }} />} Verified 18+
          </p>
        )}
        {view.status === 'USED' && <p style={{ fontWeight: 700, margin: '8px 0' }}>Checked in</p>}
        {view.status === 'CONFIRMED' && live && wide && <div style={{ margin: '12px 0' }}><HandoffCard job="ticket" title="Your live ticket is on your phone" text="The door code changes every 30 seconds and is made on your phone, so it works with no signal. Open this ticket there." stacked /></div>}
        {view.status === 'CONFIRMED' && code && !(live && wide) && <div style={{ margin: '12px 0' }}><QRCode value={code} size={240} label="Ticket QR" /></div>}
        {view.status === 'CONFIRMED' && view.qr && 'availableAt' in view.qr && (
          <p style={{ margin: '12px 0' }}>Your live QR appears {new Date(view.qr.availableAt).toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'America/Jamaica' })}, 24 hours before the start.</p>
        )}
        {view.qr?.mode === 'FIXED' && <p style={{ fontFamily: 'monospace', fontSize: 18, letterSpacing: 2 }}>{view.qr.code}</p>}
        {live && code && <p style={{ fontSize: 12, color: 'var(--label-secondary)' }}>Live code: it changes every 30 seconds. Screenshots won’t work.</p>}
        {view.status === 'CONFIRMED' && <p style={{ fontSize: 13, marginTop: 8 }}>{view.warning}</p>}
        {view.table && <p style={{ marginTop: 8, fontWeight: 600 }}>Table: {view.table.name}</p>}
      </section>

      {msg && <p role="status" className="card" style={{ padding: 12, marginBottom: 12 }}>{msg}</p>}

      {view.status === 'CONFIRMED' && (
        <>
          <p style={{ fontSize: 13, color: 'var(--label-secondary)', marginBottom: 12 }}>{view.refundLine}</p>
          {refund?.ok && (
            <button className="btn btn-secondary" style={{ width: '100%', marginBottom: 8 }} disabled={busy} onClick={() => act(() => apiJson(`/api/tickets/${id}/cancel`, { method: 'POST' }), 'Refunded to your ETA Wallet.')}>
              Get a refund · <Price usd={refund.refundCents / 100} />
            </button>
          )}
          {view.sellBackAt
            ? <button className="btn btn-secondary" style={{ width: '100%', marginBottom: 8 }} disabled={busy} onClick={() => act(() => apiJson(`/api/tickets/${id}/sell-back`, { method: 'DELETE' }), 'It’s yours again.')}>Selling back · Keep it instead</button>
            : <button className="btn btn-secondary" style={{ width: '100%', marginBottom: 8 }} disabled={busy} onClick={() => act(() => apiJson(`/api/tickets/${id}/sell-back`, { method: 'POST' }), 'Listed. You get the full price back when someone buys it; until then it’s still yours.')}>Sell back</button>}
          <div className="card" style={{ padding: 12, marginBottom: 8 }}>
            <label htmlFor="send-to" style={{ fontWeight: 600 }}>Send to someone on ETA</label>
            <input id="send-to" type="email" placeholder="Their email" value={sendTo} onChange={e => setSendTo(e.target.value)}
              style={{ width: '100%', padding: 12, borderRadius: 12, border: '1px solid var(--separator)', background: 'var(--system-bg)', fontSize: 16, margin: '8px 0', minHeight: 44 }} />
            <button className="btn btn-primary" style={{ width: '100%' }} disabled={busy || !sendTo.includes('@')} onClick={send}>Send ticket</button>
            <p style={{ fontSize: 12, color: 'var(--label-secondary)', marginTop: 6 }}>Up to 2 hours before the start. They get a new QR and yours stops working.</p>
          </div>
        </>
      )}
      <Link href={`/events/${view.event.id}`} className="btn btn-tertiary" style={{ width: '100%', textDecoration: 'none' }}>Event page</Link>
    </main>
  )
}
