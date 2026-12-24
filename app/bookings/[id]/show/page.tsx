'use client'

// Show vendor (Spec 3, proof of payment): one tap at the door. Full white
// screen with the booking QR, the vendor's name, a big status ("Paid in full
// · 2 people") and a moving live clock, so an old screenshot is easy to spot.
// The vendor scans it, types the code, or taps the name in Today.
import { useEffect, useState } from 'react'
import Link from 'next/link'
import QRCode from '@/components/QRCode'
import { apiJson } from '@/lib/api-client'
import { errorText } from '@/lib/errors'

interface View { code: string | null; qr: string | null; status: string; proof: 'PAID_IN_FULL' | 'DEPOSIT' | 'PAY_AT_PLACE' | 'FREE'; dueCents: number; paidCents: number; priceCents: number; partySize: number; name: string; at: string }
interface BookingRes { view: View; vendor: { name: string } | null }

const usd = (c: number) => `US$${(c / 100).toFixed(2)}`
const people = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`

export default function ShowVendor({ params }: { params: { id: string } }) {
  const [b, setB] = useState<BookingRes | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [now, setNow] = useState(() => new Date())

  useEffect(() => {
    let alive = true
    const load = () => apiJson<BookingRes>(`/api/bookings/${params.id}`).then(r => { if (alive) setB(r) }).catch(e => alive && setError(errorText(e, 'en')))
    void load()
    // Paying a balance shows up within seconds.
    const poll = setInterval(load, 5000)
    const tick = setInterval(() => setNow(new Date()), 250)
    // Keep the screen on while it's shown.
    let lock: { release: () => Promise<void> } | null = null
    ;(navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } }).wakeLock?.request('screen').then(l => { lock = l }).catch(() => {})
    return () => { alive = false; clearInterval(poll); clearInterval(tick); void lock?.release().catch(() => {}) }
  }, [params.id])

  if (error) return <main style={{ padding: 24 }}><p>{error}</p><Link href="/bookings">Back</Link></main>
  if (!b) return <main style={{ padding: 24 }}>Loading…</main>
  const v = b.view
  const status = v.proof === 'PAID_IN_FULL' ? `Paid in full · ${people(v.partySize)}`
    : v.proof === 'DEPOSIT' ? `Deposit paid · ${usd(v.dueCents)} due · ${people(v.partySize)}`
    : v.proof === 'PAY_AT_PLACE' ? `Pay at the place · ${usd(v.dueCents)} · ${people(v.partySize)}`
    : `Booked · ${people(v.partySize)}`
  const live = v.status === 'CONFIRMED' || v.status === 'COMPLETED'
  return (
    <main style={{ position: 'fixed', inset: 0, background: '#FFFFFF', color: '#000', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 16, padding: 24, textAlign: 'center', zIndex: 50 }}>
      <div style={{ fontSize: 22, fontWeight: 700 }}>{b.vendor?.name ?? v.name}</div>
      {live && v.qr ? <QRCode value={v.qr} size={240} label={`Booking ${v.code}`} /> : <div style={{ fontSize: 20, color: '#B3261E' }}>This booking is {v.status.toLowerCase().replace('_', '-')}</div>}
      <div style={{ fontSize: 30, fontWeight: 800, letterSpacing: 4 }}>{v.code}</div>
      <div style={{ fontSize: 24, fontWeight: 800, color: v.dueCents > 0 ? '#B26A00' : '#0B6E2E' }}>{status}</div>
      <div aria-label="Live clock" style={{ fontVariantNumeric: 'tabular-nums', fontSize: 40, fontWeight: 700 }}>
        {now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', second: '2-digit', timeZone: 'America/Jamaica' })}
        <span style={{ display: 'inline-block', width: 14, height: 14, marginLeft: 10, borderRadius: 7, background: '#0B6E2E', opacity: now.getMilliseconds() < 500 ? 1 : 0.2 }} />
      </div>
      <Link href="/bookings" className="tap" style={{ marginTop: 12, color: '#555' }}>Done</Link>
    </main>
  )
}
