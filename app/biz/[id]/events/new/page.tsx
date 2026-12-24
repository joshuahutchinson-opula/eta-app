'use client'

// New event (Spec 5): what, where, when, the photo, the rules and the ticket
// types. Sent to ETA to check; it goes live once approved.
import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { uploadPhoto } from '@/lib/api-client'
import { errorText } from '@/lib/errors'
import { CITY_CODES } from '@/lib/regions'
import { formatCity } from '@/lib/format'
import { Button, Card, CardHeader, Chip, Chips, Field, IconButton, List, NoAccess, Select, TextArea, ToggleRow } from '@/components/ui'
import { apiJson, useBiz, MoneyField, PageHead } from '../../../biz-ui'

type Kind = 'FREE' | 'PAID' | 'EARLY_BIRD' | 'VIP' | 'TABLE'
interface TypeDraft { name: string; kind: Kind; priceUsd: number | null; quantity: string; tableSize: string }
const KIND_TEXT: Record<Kind, string> = { FREE: 'Free', PAID: 'Paid', EARLY_BIRD: 'Early bird', VIP: 'VIP', TABLE: 'Table' }

export default function NewEvent({ params }: { params: { id: string } }) {
  const { biz, can } = useBiz()
  const router = useRouter()
  const [f, setF] = useState({ title: '', description: '', venueName: '', city: biz?.city ?? 'NEGRIL', start: '', end: '', photo: '', adultOnly: false, refundRule: 'NONE', sellBack: true, reentry: false, qrMode: 'FIXED' })
  const [types, setTypes] = useState<TypeDraft[]>([{ name: 'General', kind: 'PAID', priceUsd: null, quantity: '100', tableSize: '' }])
  const [busy, setBusy] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const file = useRef<HTMLInputElement>(null)

  if (!biz) return null
  if (!can('edit_listing')) return <NoAccess />
  const set = (p: Partial<typeof f>) => setF(x => ({ ...x, ...p }))
  const setType = (i: number, p: Partial<TypeDraft>) => setTypes(t => t.map((x, j) => (j === i ? { ...x, ...p } : x)))
  const ready = f.title.trim().length >= 2 && f.description.trim() && f.venueName.trim() && f.start && f.end && types.every(t => t.name.trim() && Number(t.quantity) > 0 && (t.kind === 'FREE' || (t.priceUsd ?? 0) > 0))

  const send = async () => {
    setBusy(true); setError(null)
    try {
      // Times are Jamaica time (UTC−5, no summer time).
      const at = (v: string) => new Date(`${v}:00-05:00`).toISOString()
      await apiJson(`/api/biz/${params.id}/events`, { body: {
        title: f.title.trim(), description: f.description.trim(), venueName: f.venueName.trim(), city: f.city, startAt: at(f.start), endAt: at(f.end),
        photos: f.photo ? [f.photo] : [], imageUrl: f.photo || null, adultOnly: f.adultOnly, refundRule: f.refundRule, sellBack: f.sellBack, reentry: f.reentry, qrMode: f.qrMode,
        types: types.map(t => ({ name: t.name.trim(), kind: t.kind, priceCents: t.kind === 'FREE' ? 0 : Math.round((t.priceUsd ?? 0) * 100), quantity: Number(t.quantity), tableSize: t.kind === 'TABLE' ? Number(t.tableSize) || null : null })),
      } })
      router.push(`/biz/${params.id}/events`)
    } catch (e) { setError(errorText(e, 'en')) } finally { setBusy(false) }
  }

  return (
    <div className="ui-stack" style={{ maxWidth: 720, gap: 16 }}>
      <PageHead back={`/biz/${params.id}/events`} eyebrow="Events" title="New event" />
      <Card pad lift>
        <CardHeader title="What and where" />
        <div className="ui-stack">
          <Field label="Name" value={f.title} maxLength={120} onChange={e => set({ title: e.target.value })} placeholder="Sunset Sessions" />
          <TextArea label="Lineup, dress code, what’s included" rows={4} value={f.description} maxLength={5000} onChange={e => set({ description: e.target.value })} />
          <div className="ui-grid c2 collapse">
            <Field label="Venue" value={f.venueName} maxLength={120} onChange={e => set({ venueName: e.target.value })} />
            <Select label="Town" value={f.city} onChange={e => set({ city: e.target.value })}>{CITY_CODES.map(c => <option key={c} value={c}>{formatCity(c)}</option>)}</Select>
          </div>
          <div className="ui-grid c2 collapse">
            <Field label="Starts (Jamaica time)" type="datetime-local" value={f.start} onChange={e => set({ start: e.target.value, end: f.end || e.target.value })} />
            <Field label="Ends" type="datetime-local" min={f.start} value={f.end} onChange={e => set({ end: e.target.value })} />
          </div>
          <div className="ui-hstack">
            {f.photo ? <img src={f.photo} alt="" className="biz-thumb lg" /> : <span className="biz-thumb lg" aria-hidden="true" />}
            <Button variant="quiet" size="md" loading={uploading} onClick={() => file.current?.click()}>{f.photo ? 'Change poster' : 'Add a poster or photo'}</Button>
            <input ref={file} type="file" accept="image/*" hidden onChange={async e => {
              const x = e.target.files?.[0]; if (!x) return
              setUploading(true)
              try { set({ photo: await uploadPhoto(x, 'events') }) } catch (er) { setError(errorText(er, 'en')) } finally { setUploading(false) }
            }} />
          </div>
        </div>
      </Card>
      <Card pad lift>
        <CardHeader title="Tickets" sub="The price shown is the price paid: ETA’s 5% comes out of your side." />
        <div className="ui-stack">
          {types.map((t, i) => (
            <div key={i} className="ui-card line pad ui-stack" style={{ gap: 10 }}>
              <div className="ui-hstack">
                <Field className="ui-grow" label="Ticket name" value={t.name} maxLength={60} onChange={e => setType(i, { name: e.target.value })} />
                {types.length > 1 && <IconButton icon="trash" size="sm" label={`Remove ${t.name}`} onClick={() => setTypes(x => x.filter((_, j) => j !== i))} />}
              </div>
              <Chips label="Kind">{(Object.keys(KIND_TEXT) as Kind[]).map(k => <Chip key={k} size="sm" on={t.kind === k} onClick={() => setType(i, { kind: k })}>{KIND_TEXT[k]}</Chip>)}</Chips>
              <div className="ui-grid c3">
                {t.kind !== 'FREE' && <MoneyField label="Price" usd={t.priceUsd} onUsd={priceUsd => setType(i, { priceUsd })} hint="" />}
                <Field label="How many" inputMode="numeric" value={t.quantity} onChange={e => setType(i, { quantity: e.target.value.replace(/\D/g, '') })} />
                {t.kind === 'TABLE' && <Field label="Seats a table" inputMode="numeric" value={t.tableSize} onChange={e => setType(i, { tableSize: e.target.value.replace(/\D/g, '') })} />}
              </div>
            </div>
          ))}
          <Button variant="outline" size="md" icon="plus" onClick={() => setTypes(x => [...x, { name: 'VIP', kind: 'VIP', priceUsd: null, quantity: '50', tableSize: '' }])}>Add a ticket type</Button>
        </div>
      </Card>
      <Card pad lift>
        <CardHeader title="Rules" />
        <div className="ui-stack">
          <Select label="Refunds" value={f.refundRule} onChange={e => set({ refundRule: e.target.value })}>
            <option value="NONE">No refunds (unless cancelled or a big change)</option><option value="DAYS_7">Up to 7 days before</option><option value="HOURS_24">Up to 24 hours before</option>
          </Select>
          <Select label="Ticket QR" value={f.qrMode} onChange={e => set({ qrMode: e.target.value })}>
            <option value="FIXED">Fixed: one scan in; works in Apple and Google Wallet</option><option value="LIVE">Live: changes every 30 seconds; best over 500 tickets</option>
          </Select>
          <List line>
            <ToggleRow title="18+" sub="ID checked at the door" checked={f.adultOnly} onChange={v => set({ adultOnly: v })} />
            <ToggleRow title="Sell back" sub="Guests who can’t come can sell their ticket back" checked={f.sellBack} onChange={v => set({ sellBack: v })} />
            <ToggleRow title="Re-entry" sub="Scan out and back in" checked={f.reentry} onChange={v => set({ reentry: v })} />
          </List>
        </div>
      </Card>
      {error && <p role="alert" className="ui-field-error">{error}</p>}
      <div className="ui-hstack" style={{ position: 'sticky', bottom: 12 }}>
        <Button className="ui-grow" loading={busy} disabled={!ready} onClick={() => void send()}>Send to ETA to check</Button>
        <Button variant="quiet" href={`/biz/${params.id}/events`}>Cancel</Button>
      </div>
      <p className="ui-small">ETA checks every new event, usually the same day. It goes live once it’s approved.</p>
    </div>
  )
}
