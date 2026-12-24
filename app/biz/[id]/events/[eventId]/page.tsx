'use client'

// One event (Spec 5, redesign "Event" and "Web · Event"): sold and takings,
// each ticket type (end one early, add one), promo codes, the guest list
// (find a guest, add a name), who's on the door, the payout for this event
// (ask for up to half early), changes (a big change offers every guest a
// refund for 7 days) and cancelling (everyone refunded in full). Money only
// with see_money.
import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { errorText } from '@/lib/errors'
import Icon from '@/lib/icons'
import { Avatar, BarChart, Button, Card, CardHeader, EmptyState, ErrorBox, Field, List, ListRow, Meter, NoAccess, SearchField, Sheet, Skeleton, StatTile, StatusTag, ToggleRow } from '@/components/ui'
import type { DoorList } from '@/lib/door-offline'
import { apiJson, jmClock, jmDayKey, jmDayLabel, leftUntil, useBiz, useMoney, MoneyField, PageHead } from '../../../biz-ui'

interface Ev { id: string; title: string; startAt: string; endAt: string; venueName: string; status: string; types?: { id: string; name: string; kind: string; quantity: number; taken: number; priceCents?: number; endedAt: string | null }[] }
interface Sales {
  sales: { byType: { id: string; name: string; kind: string; priceCents: number; quantity: number; sold: number; takenCents: number; endedAt: string | null }[]; takenCents: number; refunded: number; guestList: number; sources: Record<string, number>; promoCodes: { code: string; uses: number; maxUses: number | null }[]; checkedIn: number; tickets: number }
  payout: { grossCents: number; feeCents: number; netCents: number; paidEarlyCents: number; payableAt: string; state: string; dueCents: number }
}
const PAYOUT: Record<string, string> = { HELD_UNTIL_EVENT: 'Held until the event has happened, then paid the Monday after, once doors close and nobody disputes.', HOLDING: 'Held for 7 days after the event.', DUE: 'Due in the next payout.', CANCELLED: 'Cancelled: nothing is paid.' }
const SOURCE: Record<string, string> = { app: 'ETA app', web: 'Web', share: 'Shared link', qr: 'Poster QR', promo: 'Promo code' }
type Sheetname = 'promo' | 'guest' | 'change' | 'type' | 'early' | null

export default function EventScreen({ params }: { params: { id: string; eventId: string } }) {
  const { biz, can } = useBiz()
  const money = useMoney()
  const base = `/api/biz/${params.id}/events/${params.eventId}`
  const [ev, setEv] = useState<Ev | null | undefined>(undefined)
  const [data, setData] = useState<Sales | null>(null)
  const [door, setDoor] = useState<DoorList | null>(null)
  const [doorStaff, setDoorStaff] = useState<string[]>([])
  const [error, setError] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [sheet, setSheet] = useState<Sheetname>(null)

  const load = useCallback(async () => {
    setError(null)
    const list = await apiJson<{ events: Ev[] }>(`/api/biz/${params.id}/events`)
    setEv(list.events.find(e => e.id === params.eventId) ?? null)
    if (can('see_money')) setData(await apiJson<Sales>(`${base}/sales`))
    apiJson<{ list: DoorList }>(`${base}/door`).then(r => setDoor(r.list)).catch(() => {})
    if (can('owner')) apiJson<{ staff: Array<{ name: string; role: string }> }>(`/api/biz/${params.id}/staff`).then(r => setDoorStaff(r.staff.filter(s => s.role === 'DOOR').map(s => s.name.split(' ')[0]))).catch(() => {})
  }, [base, can, params.id, params.eventId])
  useEffect(() => { if (biz) load().catch(e => setError(errorText(e, 'en'))) }, [biz, load])

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setMsg(null)
    try { await fn(); setMsg(ok); setSheet(null); await load() } catch (e) { setMsg(errorText(e, 'en')) }
  }
  const guests = useMemo(() => (door?.rows ?? []).filter(r => !q || r.holder.toLowerCase().includes(q.toLowerCase())), [door, q])

  if (!biz) return null
  if (!can('see_money') && !can('edit_listing')) return <NoAccess />
  if (ev === null) return <EmptyState icon="ticket" title="Event not found" action={<Button href={`/biz/${params.id}/events`}>Events</Button>} />
  if (!ev) return error ? <ErrorBox text={error} onRetry={() => load().catch(e => setError(errorText(e, 'en')))} /> : <Skeleton h={320} r={16} />

  const manage = can('edit_listing')
  const live = ev.status === 'LIVE' && Date.parse(ev.endAt) > Date.now()
  const sold = data?.sales.tickets ?? (ev.types ?? []).reduce((n, t) => n + t.taken, 0)
  const total = data ? data.sales.byType.reduce((n, t) => n + t.quantity, 0) : (ev.types ?? []).reduce((n, t) => n + t.quantity, 0)
  const tonight = jmDayKey(ev.startAt) === jmDayKey()
  const whenText = `${tonight ? 'Tonight' : jmDayLabel(ev.startAt, { weekday: 'short', day: 'numeric', month: 'short' })} · ${jmClock(ev.startAt)}`
  const share = async () => {
    const url = `${location.origin}/events/${ev.id}`
    try { if (navigator.share) await navigator.share({ title: ev.title, url }); else { await navigator.clipboard.writeText(url); setMsg('Link copied.') } } catch { /* closed */ }
  }
  const types = data?.sales.byType ?? (ev.types ?? []).map(t => ({ ...t, sold: t.taken, priceCents: t.priceCents ?? 0, takenCents: 0 }))
  const sources = Object.entries(data?.sales.sources ?? {}).sort((a, b) => b[1] - a[1])
  const earlyMax = data ? Math.max(0, Math.floor(data.payout.netCents / 2) - data.payout.paidEarlyCents) : 0
  const doorBtn = live && <Button icon="qr" href={`/biz/${params.id}/events/${ev.id}/door`}>Open Door mode</Button>

  const typesCard = (
    <Card lift pad>
      <CardHeader title="Ticket types" />
      <div className="ui-stack" style={{ gap: 12 }}>
        {types.map(t => (
          <div key={t.id} className="ui-stack" style={{ gap: 6 }}>
            <div className="ui-between"><span className="ui-t3">{t.name} <span className="ui-small">· {t.priceCents ? money(t.priceCents) : 'Free'}{t.endedAt ? ' · ended' : ''}</span></span><span className="ui-t3 ui-num">{t.sold}/{t.quantity}</span></div>
            <Meter value={t.sold} max={t.quantity} label={`${t.name} sold`} />
            {manage && !t.endedAt && live && <span><Button size="sm" variant="plain" onClick={() => { if (window.confirm(`Stop selling ${t.name}? Tickets already sold stay.`)) void run(() => apiJson(`${base}/types/${t.id}`, { method: 'PATCH', body: { end: true } }), `${t.name} ended.`) }}>End early</Button></span>}
          </div>
        ))}
        {manage && live && <Button variant="outline" size="md" icon="plus" onClick={() => setSheet('type')}>Add a ticket type</Button>}
      </div>
    </Card>
  )
  const guestCard = (
    <Card lift pad>
      <CardHeader title={`Guest list · ${door?.rows.length ?? 0}`} sub={`Doors at ${jmClock(ev.startAt)}`} action={manage && live ? <Button size="sm" variant="quiet" icon="plus" onClick={() => setSheet('guest')}>Add a name</Button> : undefined} />
      <SearchField label="Find a guest" placeholder="Find a guest" kbd={null} value={q} onChange={setQ} />
      {guests.length === 0
        ? <EmptyState compact icon="users" title={q ? 'Nobody by that name' : 'Nobody yet'} />
        : <List style={{ marginTop: 10 }}>{guests.slice(0, 60).map(g => (
            <ListRow key={g.ticketId} lead={<Avatar name={g.holder} src={g.photoUrl} size={36} />} title={g.holder} sub={`${g.type}${g.table ? ` · ${g.table}` : ''}${g.verified18 ? ' · Verified 18+' : ''}`}
              trail={<StatusTag tone={g.status === 'VALID' ? 'here' : g.status === 'IN' ? 'ok' : 'due'}>{g.status === 'VALID' ? 'Not in yet' : g.status === 'IN' ? `In ${g.at ? jmClock(g.at) : ''}` : 'Stepped out'}</StatusTag>} />
          ))}</List>}
    </Card>
  )
  const payoutCard = data && (
    <Card lift pad>
      <CardHeader title="Payout for this event" />
      <p className="ui-sub" style={{ margin: '0 0 12px' }}>{PAYOUT[data.payout.state] ?? ''} {data.payout.state !== 'CANCELLED' && `Payout ${jmDayLabel(data.payout.payableAt, { weekday: 'short', day: 'numeric', month: 'short' })}.`}</p>
      <List line>
        <div className="ui-row"><span className="ui-small ui-grow">Ticket sales</span><b className="ui-num">{money(data.payout.grossCents)}</b></div>
        <div className="ui-row"><span className="ui-small ui-grow">ETA’s 5%</span><b className="ui-num">−{money(data.payout.feeCents)}</b></div>
        {data.payout.paidEarlyCents > 0 && <div className="ui-row"><span className="ui-small ui-grow">Paid early</span><b className="ui-num">−{money(data.payout.paidEarlyCents)}</b></div>}
        <div className="ui-row"><span className="ui-t3 ui-grow">You get</span><b className="ui-num">{money(data.payout.netCents - data.payout.paidEarlyCents)}</b></div>
      </List>
      {can('owner') && live && earlyMax > 0 && <div className="ui-stack" style={{ marginTop: 12, gap: 8 }}>
        <div className="ui-between"><span className="ui-sub">Early payout available</span><b className="ui-num">{money(earlyMax)}</b></div>
        <Button variant="quiet" onClick={() => setSheet('early')}>Ask for up to 50% early</Button>
      </div>}
    </Card>
  )
  const moreList = (
    <List>
      <ListRow title="Promo codes" sub={data?.sales.promoCodes.length ? data.sales.promoCodes.map(p => `${p.code} · ${p.uses} used`).join(' · ') : 'None yet'} chevron={manage && live} onClick={manage && live ? () => setSheet('promo') : undefined} />
      <ListRow title="Guest list" sub={`${data?.sales.guestList ?? (door?.rows.filter(r => r.type === 'Guest list').length ?? 0)} names`} chevron={manage && live} onClick={manage && live ? () => setSheet('guest') : undefined} />
      <ListRow title="Door staff" sub={doorStaff.length ? doorStaff.join(', ') : 'Add door staff in Team'} chevron href={can('owner') ? `/biz/${params.id}/team` : undefined} />
      {manage && live && <ListRow title="Change the event" sub="Time, venue or lineup" chevron onClick={() => setSheet('change')} />}
    </List>
  )

  return (
    <div className="ui-stack" style={{ gap: 18 }}>
      {msg && <p role="status" className="ui-sub">{msg}</p>}
      {/* Phone */}
      <div className="ui-phone-only ui-stack" style={{ gap: 14 }}>
        <div className="ui-between">
          <Link href={`/biz/${params.id}/events`} className="ui-iconbtn" aria-label="Back"><Icon name="back" size={19} /></Link>
          <StatusTag tone={live ? 'req' : 'here'}>{ev.status === 'LIVE' ? whenText : ev.status === 'IN_REVIEW' ? 'In review' : ev.status === 'CANCELLED' ? 'Cancelled' : 'Draft'}</StatusTag>
          <Button variant="plain" size="sm" icon="share" onClick={() => void share()} aria-label="Share" />
        </div>
        <h1 className="ui-t1">{ev.title}</h1>
        <div className="ui-grid c2">
          <StatTile label="Sold" value={<>{sold}<span className="ui-small">/{total}</span></>} />
          {data && <StatTile label="Ticket sales" value={money(data.sales.takenCents)} />}
        </div>
        {typesCard}
        {moreList}
        {payoutCard}
        {doorBtn && <div style={{ position: 'sticky', bottom: 12 }}>{doorBtn}</div>}
      </div>

      {/* Web */}
      <div className="ui-wide-only ui-stack" style={{ gap: 18 }}>
        <PageHead back={`/biz/${params.id}/events`} eyebrow={`Event · ${jmDayLabel(ev.startAt, { weekday: 'short', day: 'numeric', month: 'short' })} · ${jmClock(ev.startAt)}`} title={ev.title}
          actions={<><Button variant="outline" size="md" icon="share" onClick={() => void share()}>Share link</Button>{doorBtn}</>} />
        <div className="ui-grid c3">
          <StatTile lift label="Sold" value={`${sold} / ${total}`} sub={`${Math.max(0, total - sold)} left${data ? ` · ${data.sales.checkedIn} in` : ''}`} />
          {data ? <StatTile lift label="Takings" value={money(data.sales.takenCents)} sub={`after ETA fee ${money(data.payout.netCents)}`} /> : <StatTile lift label="Guest list" value={door?.rows.length ?? 0} />}
          <StatTile lift label="Doors open" value={jmClock(ev.startAt)} sub={`${leftUntil(ev.startAt)?.replace(' left', '') ?? 'Now'}${doorStaff.length ? ` · ${doorStaff.join(' and ')} on the door` : ''}`} />
        </div>
        <div className="biz-cols c-1-1">
          <Card lift pad>
            <CardHeader title="Where buyers came from" sub={data ? `${data.sales.refunded} refunded` : undefined} />
            {sources.length ? <BarChart label="Buyers by source" height={150} bars={sources.map(([k, n]) => ({ label: SOURCE[k] ?? k, value: n, text: `${n} tickets` }))} /> : <EmptyState compact icon="ticket" title="No sales yet" />}
          </Card>
          {typesCard}
        </div>
        <div className="biz-cols c-2-1">
          {guestCard}
          <div className="ui-stack" style={{ gap: 18 }}>{payoutCard}{moreList}
            {manage && ev.status !== 'CANCELLED' && Date.parse(ev.endAt) > Date.now() && <Button variant="danger" onClick={() => { if (window.confirm('Cancel the event? Every guest is refunded in full at once, and you are paid nothing for it.')) void run(() => apiJson(`${base}/cancel`, { method: 'POST' }), 'Cancelled. Every guest was refunded.') }}>Cancel event</Button>}
          </div>
        </div>
      </div>
      <div className="ui-phone-only">
        {manage && ev.status !== 'CANCELLED' && Date.parse(ev.endAt) > Date.now() && <Button block variant="plain" onClick={() => { if (window.confirm('Cancel the event? Every guest is refunded in full at once, and you are paid nothing for it.')) void run(() => apiJson(`${base}/cancel`, { method: 'POST' }), 'Cancelled. Every guest was refunded.') }}>Cancel event</Button>}
      </div>

      <EventSheets which={sheet} onClose={() => setSheet(null)} run={run} base={base} earlyMax={earlyMax} />
    </div>
  )
}

function EventSheets({ which, onClose, run, base, earlyMax }: { which: Sheetname; onClose: () => void; run: (fn: () => Promise<unknown>, ok: string) => Promise<void>; base: string; earlyMax: number }) {
  const money = useMoney()
  const [promo, setPromo] = useState({ code: '', percent: '', maxUses: '' })
  const [guest, setGuest] = useState({ name: '', phone: '' })
  const [change, setChange] = useState({ start: '', venue: '', lineup: '', headlinerOut: false })
  const [type, setType] = useState({ name: '', priceUsd: null as number | null, quantity: '50' })
  const [early, setEarly] = useState<number | null>(null)
  return (
    <>
      <Sheet open={which === 'promo'} onClose={onClose} title="New promo code" footer={<Button block disabled={!promo.code || !(Number(promo.percent) > 0)} onClick={() => void run(() => apiJson(`${base}/promo-codes`, { body: { code: promo.code, percentBps: Math.round(Number(promo.percent) * 100), maxUses: promo.maxUses ? Number(promo.maxUses) : null } }), 'Promo code added.')}>Add code</Button>}>
        <div className="ui-grid c3">
          <Field label="Code" placeholder="YAAD10" value={promo.code} onChange={e => setPromo({ ...promo, code: e.target.value.toUpperCase().replace(/\s/g, '') })} />
          <Field label="% off" inputMode="numeric" value={promo.percent} onChange={e => setPromo({ ...promo, percent: e.target.value.replace(/[^\d.]/g, '') })} />
          <Field label="Uses (empty = any)" inputMode="numeric" value={promo.maxUses} onChange={e => setPromo({ ...promo, maxUses: e.target.value.replace(/\D/g, '') })} />
        </div>
      </Sheet>
      <Sheet open={which === 'guest'} onClose={onClose} title="Add to the guest list" sub="A free ticket. It scans like any ticket and earns no points." footer={<Button block disabled={!guest.name.trim()} onClick={() => void run(() => apiJson(`${base}/guest-list`, { body: { name: guest.name.trim(), phone: guest.phone || null } }), `${guest.name} is on the guest list.`).then(() => setGuest({ name: '', phone: '' }))}>Add guest</Button>}>
        <div className="ui-stack">
          <Field label="Name" value={guest.name} onChange={e => setGuest({ ...guest, name: e.target.value })} />
          <Field label="Phone (optional)" type="tel" placeholder="+1 876…" value={guest.phone} onChange={e => setGuest({ ...guest, phone: e.target.value })} />
        </div>
      </Sheet>
      <Sheet open={which === 'change'} onClose={onClose} title="Change the event" sub="A new date, a new venue or the headliner pulling out lets every guest get a refund within 7 days. A start moved by an hour or less, or a lineup addition, is only a notice."
        footer={<Button block disabled={!change.start && !change.venue && !change.lineup && !change.headlinerOut} onClick={() => void run(() => apiJson(base, { method: 'PATCH', body: {
          ...(change.start ? { startAt: new Date(`${change.start}:00-05:00`).toISOString() } : {}), ...(change.venue ? { venueName: change.venue } : {}),
          ...(change.lineup ? { lineupAdded: change.lineup } : {}), ...(change.headlinerOut ? { headlinerOut: true } : {}),
        } }), 'Saved. Guests were told.')}>Save and tell guests</Button>}>
        <div className="ui-stack">
          <Field label="New start (Jamaica time)" type="datetime-local" value={change.start} onChange={e => setChange({ ...change, start: e.target.value })} />
          <Field label="New venue" value={change.venue} onChange={e => setChange({ ...change, venue: e.target.value })} />
          <Field label="Add to the lineup" value={change.lineup} onChange={e => setChange({ ...change, lineup: e.target.value })} />
          <List line><ToggleRow title="The headliner pulled out" checked={change.headlinerOut} onChange={v => setChange({ ...change, headlinerOut: v })} /></List>
        </div>
      </Sheet>
      <Sheet open={which === 'type'} onClose={onClose} title="Add a ticket type" footer={<Button block disabled={!type.name.trim() || !(Number(type.quantity) > 0)} onClick={() => void run(() => apiJson(`${base}/types`, { body: { name: type.name.trim(), kind: type.priceUsd ? 'PAID' : 'FREE', priceCents: Math.round((type.priceUsd ?? 0) * 100), quantity: Number(type.quantity) } }), `${type.name} on sale.`)}>Start selling</Button>}>
        <div className="ui-grid c3">
          <Field label="Name" value={type.name} onChange={e => setType({ ...type, name: e.target.value })} />
          <MoneyField label="Price" usd={type.priceUsd} onUsd={priceUsd => setType({ ...type, priceUsd })} hint="Empty = free" />
          <Field label="How many" inputMode="numeric" value={type.quantity} onChange={e => setType({ ...type, quantity: e.target.value.replace(/\D/g, '') })} />
        </div>
      </Sheet>
      <Sheet open={which === 'early'} onClose={onClose} title="Ask for money early" sub={`Up to ${money(earlyMax)} now. ETA decides case by case.`} footer={<Button block disabled={!early || Math.round(early * 100) > earlyMax} onClick={() => void run(() => apiJson(`${base}/early-payout`, { body: { amountCents: Math.round((early ?? 0) * 100) } }), 'Asked. ETA decides case by case.')}>Ask ETA</Button>}>
        <MoneyField label="Amount" usd={early} onUsd={setEarly} hint={`Up to ${money(earlyMax)}`} />
      </Sheet>
    </>
  )
}
