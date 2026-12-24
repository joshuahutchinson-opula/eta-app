// components/events/TicketSheet.tsx — Get tickets (Spec 5). Choose a ticket
// type, it's held for 10 minutes with a countdown, then one tap pays from the
// wallet: the price shown is the price paid, minus any promo code. One ticket
// per account. Sold out: Join the waitlist. Tables: reserve and pay for the
// table; everyone on it still gets their own entry ticket.
'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import Icon from '@/lib/icons'
import Price from '@/components/Price'
import { apiJson } from '@/lib/api-client'
import { useErrorText } from '@/lib/i18n-client'
import { triggerHaptic } from '@/lib/haptics'

interface TypeRow { id: string; name: string; kind: string; description: string | null; priceCents: number; tableSize: number | null; onSale: boolean; opensAt: string | null; left: number; soldOut: boolean }
interface View {
  types: TypeRow[]; soldOut: boolean; refundLine: string; holdMinutes: number; earlyAccessUntil: string | null
  mine: { id: string; status: string; holdUntil: string | null; typeId: string | null } | null
  waitlist: { status: string; offerUntil: string | null; offerTypeId: string | null } | null
  crewGoing: { userId: string; name: string }[]
}

export default function TicketSheet({ eventId, open, onClose, onChanged, inline = false }: { eventId: string; open: boolean; onClose: () => void; onChanged: () => void; /** Wide screens: the same panel as a card beside the page. */ inline?: boolean }) {
  const errorText = useErrorText()
  const [view, setView] = useState<View | null>(null)
  const [hold, setHold] = useState<{ ticketId: string; until: number; priceCents: number; name: string } | null>(null)
  const [promo, setPromo] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ text: string; code?: string } | null>(null)
  const [done, setDone] = useState<string | null>(null)
  const [now, setNow] = useState(Date.now())

  const load = useCallback(() => apiJson<View>(`/api/events/${eventId}/tickets`).then(v => {
    setView(v)
    if (v.mine?.status === 'HELD' && v.mine.holdUntil) {
      const type = v.types.find(t => t.id === v.mine!.typeId)
      setHold({ ticketId: v.mine.id, until: Date.parse(v.mine.holdUntil), priceCents: type?.priceCents ?? 0, name: type?.name ?? 'Ticket' })
    }
  }).catch(() => {}), [eventId])

  useEffect(() => { if (open) { setMsg(null); setDone(null); load() } }, [open, load])
  useEffect(() => {
    if (!hold) return
    const i = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(i)
  }, [hold])

  const left = hold ? Math.max(0, Math.round((hold.until - now) / 1000)) : 0
  useEffect(() => { if (hold && left === 0) { setHold(null); setMsg({ text: 'Your hold ran out. The ticket went back on sale and nothing was charged.' }); load() } }, [hold, left, load])

  const fail = (e: unknown) => {
    const err = e as { code?: string }
    setMsg({ text: errorText(e), code: err.code })
    if (err.code === 'SOLD_OUT') load()
  }

  const pick = async (t: TypeRow) => {
    setBusy(true); setMsg(null)
    try {
      if (t.kind === 'TABLE') {
        await apiJson(`/api/events/${eventId}/tables`, { method: 'POST', body: { typeId: t.id } })
        setDone('Your table is reserved. Add your crew from your tickets; each of them gets their own entry ticket.')
        onChanged(); load()
        return
      }
      const r = await apiJson<{ ticketId: string; status: string; holdUntil: string | null; priceCents: number }>(`/api/events/${eventId}/tickets`, { method: 'POST', body: { typeId: t.id } })
      triggerHaptic('medium')
      if (r.status === 'CONFIRMED') { setDone(r.ticketId); onChanged(); return }
      setHold({ ticketId: r.ticketId, until: Date.parse(r.holdUntil!), priceCents: r.priceCents, name: t.name })
    } catch (e) { fail(e) } finally { setBusy(false) }
  }

  const pay = async () => {
    if (!hold) return
    setBusy(true); setMsg(null)
    try {
      await apiJson(`/api/tickets/${hold.ticketId}/pay`, { method: 'POST', body: promo.trim() ? { promoCode: promo.trim() } : {} })
      triggerHaptic('heavy')
      setDone(hold.ticketId); setHold(null); onChanged()
    } catch (e) { fail(e) } finally { setBusy(false) }
  }

  const letGo = async () => {
    if (!hold) return
    await apiJson(`/api/tickets/${hold.ticketId}/release`, { method: 'POST' }).catch(() => {})
    setHold(null); load()
  }

  const waitlist = async (join: boolean) => {
    setBusy(true)
    try { await apiJson(`/api/events/${eventId}/waitlist`, { method: join ? 'POST' : 'DELETE' }); await load() } catch (e) { fail(e) } finally { setBusy(false) }
  }

  const mm = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`
  const offer = view?.waitlist?.status === 'OFFERED' && view.waitlist.offerUntil ? view.waitlist : null

  const body = (
        <div style={{ padding: '8px 16px 24px' }}>
          <h2 className="xev-tix-h" style={{ fontSize: 20, fontWeight: 700, marginBottom: 4 }}>Get tickets{inline && hold ? <span className="ui-tag due"><Icon name="clock" size={13} /> Held for {mm}</span> : null}</h2>
          {view && <p style={{ fontSize: 13, color: 'var(--label-secondary)', marginBottom: 12 }}>{view.refundLine}</p>}
          {msg && (
            <p role="alert" className="card" style={{ padding: 12, marginBottom: 12, fontSize: 14 }}>
              {msg.text}{' '}
              {msg.code === 'INSUFFICIENT_FUNDS' && <Link href="/wallet" style={{ fontWeight: 700 }}>Top up</Link>}
              {msg.code === 'DOB_NEEDED' && <Link href="/profile" style={{ fontWeight: 700 }}>Add it</Link>}
              {msg.code === 'ONE_PER_EVENT' && <Link href="/bookings" style={{ fontWeight: 700 }}>See your ticket</Link>}
            </p>
          )}

          {done ? (
            <div style={{ textAlign: 'center', padding: '16px 0' }}>
              <Icon name="check" size={32} style={{ color: 'var(--rum)' }} />
              <p style={{ fontSize: 17, fontWeight: 700, margin: '8px 0 16px' }}>{done.startsWith('Your table') ? done : 'Your ticket is in the app, and on your trip.'}</p>
              {!done.startsWith('Your table') && <Link className="btn btn-primary" href={`/tickets/${done}`} style={{ width: '100%', textDecoration: 'none' }}>See ticket</Link>}
              <button className="btn btn-secondary" style={{ width: '100%', marginTop: 8 }} onClick={onClose}>Done</button>
            </div>
          ) : hold ? (
            <div>
              <div className="card" style={{ padding: 14, marginBottom: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span><strong>{hold.name}</strong><br /><span style={{ fontSize: 13, color: 'var(--label-secondary)' }}>Held for you · {mm}</span></span>
                <strong>{hold.priceCents ? <Price usd={hold.priceCents / 100} /> : 'Free'}</strong>
              </div>
              {hold.priceCents > 0 && (
                <input aria-label="Promo code" placeholder="Promo code" value={promo} onChange={e => setPromo(e.target.value.toUpperCase())}
                  style={{ width: '100%', padding: 12, borderRadius: 12, border: '1px solid var(--separator)', background: 'var(--system-bg)', fontSize: 16, marginBottom: 12, minHeight: 44 }} />
              )}
              <button className="btn btn-primary" style={{ width: '100%' }} disabled={busy} onClick={pay}>
                Pay from wallet{hold.priceCents ? <>&nbsp;·&nbsp;<Price usd={hold.priceCents / 100} /></> : null}
              </button>
              <p style={{ fontSize: 12, color: 'var(--label-secondary)', marginTop: 8 }}>Nothing is added at checkout. A promo code comes off this price.</p>
              <button className="btn btn-secondary" style={{ width: '100%', marginTop: 8 }} onClick={letGo}>Let it go</button>
            </div>
          ) : view ? (
            <div>
              {view.earlyAccessUntil && <p style={{ fontSize: 13, marginBottom: 10 }}><Icon name="star" size={13} /> Insider early access until {new Date(view.earlyAccessUntil).toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'America/Jamaica' })}</p>}
              {view.crewGoing.length > 0 && <p style={{ fontSize: 13, marginBottom: 10 }}>Going from your crew: {view.crewGoing.map(c => c.name).join(', ')}</p>}
              {offer && <p className="card" style={{ padding: 12, marginBottom: 10, fontWeight: 600 }}>A ticket is held for you from the waitlist until {new Date(offer.offerUntil!).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Jamaica' })}.</p>}
              {view.types.map(t => {
                const offered = offer?.offerTypeId === t.id
                const can = (t.onSale && !t.soldOut) || offered
                return (
                  <button key={t.id} className="card" disabled={busy || !can || Boolean(view.mine && t.kind !== 'TABLE')} onClick={() => pick(t)}
                    style={{ display: 'flex', width: '100%', justifyContent: 'space-between', alignItems: 'center', padding: 14, marginBottom: 8, textAlign: 'left', opacity: can ? 1 : 0.55 }}>
                    <span>
                      <strong>{t.name}</strong>{t.kind === 'TABLE' && t.tableSize ? ` · seats ${t.tableSize}` : ''}
                      {t.description && <><br /><span style={{ fontSize: 13, color: 'var(--label-secondary)' }}>{t.description}</span></>}
                      <br /><span style={{ fontSize: 12, color: 'var(--label-secondary)' }}>{offered ? 'Held for you' : t.soldOut ? 'Sold out' : !t.onSale && t.opensAt ? `On sale ${new Date(t.opensAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'America/Jamaica' })}` : t.left <= 20 ? `${t.left} left` : ''}</span>
                    </span>
                    <strong>{t.priceCents ? <Price usd={t.priceCents / 100} /> : 'Free'}</strong>
                  </button>
                )
              })}
              {view.mine && view.mine.status !== 'HELD' && <Link href={`/tickets/${view.mine.id}`} className="btn btn-secondary" style={{ width: '100%', textDecoration: 'none' }}>You have a ticket · See it</Link>}
              {view.soldOut && !view.mine && !offer && (
                view.waitlist?.status === 'WAITING'
                  ? <button className="btn btn-secondary" style={{ width: '100%' }} disabled={busy} onClick={() => waitlist(false)}>On the waitlist · Leave it</button>
                  : <button className="btn btn-primary" style={{ width: '100%' }} disabled={busy} onClick={() => waitlist(true)}>Join the waitlist</button>
              )}
              <p style={{ fontSize: 12, color: 'var(--label-secondary)', marginTop: 10 }}>One ticket per person. It’s held for {view.holdMinutes} minutes while you pay.</p>
            </div>
          ) : null}
        </div>
  )

  if (inline) return <div className="ui-card xev-tix" role="region" aria-label="Get tickets">{body}</div>

  return (
    <>
      <div className={`bottom-sheet-overlay ${open ? 'open' : ''}`} onClick={hold ? undefined : onClose} />
      <div className={`bottom-sheet ${open ? 'open' : ''}`} role="dialog" aria-modal="true" aria-label="Get tickets">
        <div className="sheet-grabber" />
        {body}
      </div>
    </>
  )
}
