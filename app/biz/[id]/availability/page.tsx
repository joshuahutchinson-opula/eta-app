'use client'

// Availability (Spec 3): what guests can book — tables, experiences, rides.
// Set once: the times each week, places per time, party size, confirm mode
// (instant or on request), payment and cancellation rule; then only touch it
// for exceptions (closed days). A change that would overbook warns first;
// existing bookings always stay.
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { errorText } from '@/lib/errors'
import { apiJson, field, label } from '../../biz-client'

const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const
interface Bookable { id: string; kind: string; name: string; times: Record<string, string[]>; placesPerTime: number; countBy: string; tableSize: number | null; partyMax: number; confirmMode: string; payment: string; depositBps: number; priceCents: number; perPerson: boolean; rule: string; closedDays: string[]; active: boolean }
type Draft = Omit<Bookable, 'id'>

const blank: Draft = { kind: 'TABLE', name: 'Tables', times: Object.fromEntries(DAYS.map(d => [d, ['18:00', '18:30', '19:00', '19:30', '20:00', '20:30', '21:00']])), placesPerTime: 6, countBy: 'TABLES', tableSize: 4, partyMax: 8, confirmMode: 'INSTANT', payment: 'FREE', depositBps: 0, priceCents: 0, perPerson: true, rule: 'STANDARD', closedDays: [], active: true }

export default function Availability({ params }: { params: { id: string } }) {
  const [list, setList] = useState<Bookable[]>([])
  const [edit, setEdit] = useState<(Draft & { id?: string }) | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const load = () => apiJson<{ bookables: Bookable[] }>(`/api/biz/${params.id}/bookables`).then(r => setList(r.bookables))
  useEffect(() => { load().catch(e => setMsg(errorText(e, 'en'))) }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const save = async (confirm = false): Promise<void> => {
    if (!edit) return
    const { id, ...body } = edit
    const payload = { ...body, countBy: body.kind === 'TABLE' ? 'TABLES' : 'PEOPLE', tableSize: body.kind === 'TABLE' ? body.tableSize : null }
    try {
      if (id) await apiJson(`/api/biz/${params.id}/bookables/${id}`, { method: 'PATCH', body: { ...payload, confirm } })
      else await apiJson(`/api/biz/${params.id}/bookables`, { body: payload })
      setEdit(null); setMsg('Saved.'); await load()
    } catch (e) {
      const err = e as { code?: string; data?: { overbooked?: unknown[] } }
      if (err.code === 'OVERBOOK' && window.confirm(`${errorText(e, 'en')}`)) return save(true)
      setMsg(errorText(e, 'en'))
    }
  }
  const set = (patch: Partial<Draft>) => setEdit(d => (d ? { ...d, ...patch } : d))

  return (
    <main>
      <Link href={`/biz/${params.id}/listing`} style={{ color: 'var(--rum-text)', fontWeight: 600 }}>‹ Listing</Link>
      <h1 style={{ fontSize: 26, fontWeight: 800, margin: '8px 0 12px' }}>Availability</h1>
      {msg && <p role="status" className="card" style={{ padding: 12, marginBottom: 12 }}>{msg}</p>}
      {!edit && (
        <>
          {list.length === 0 && <p style={{ color: 'var(--label-secondary)' }}>Nothing bookable yet: guests see Call or Message instead of Book.</p>}
          {list.map(b => (
            <button key={b.id} className="card" style={{ display: 'block', width: '100%', textAlign: 'left', padding: 14, marginBottom: 8 }} onClick={() => setEdit({ ...b })}>
              <strong>{b.name}</strong> · {b.kind.toLowerCase()} · {b.placesPerTime} {b.countBy === 'TABLES' ? 'tables' : 'places'} a time · {b.confirmMode === 'INSTANT' ? 'instant' : 'on request'} · {b.payment.toLowerCase().replace('_', ' ')}{b.active ? '' : ' · off'}
            </button>
          ))}
          <button className="btn btn-primary" onClick={() => setEdit({ ...blank })}>Add something bookable</button>
        </>
      )}
      {edit && (
        <section>
          <label style={label}>What</label>
          <div style={{ display: 'flex', gap: 6 }}>{(['TABLE', 'EXPERIENCE', 'RIDE'] as const).map(k => <button key={k} className={`chip ${edit.kind === k ? 'active' : ''}`} onClick={() => set({ kind: k })}>{k.toLowerCase()}</button>)}</div>
          <label style={label}>Name</label>
          <input style={field} value={edit.name} onChange={e => set({ name: e.target.value })} />
          <label style={label}>Times each week (Jamaica time, comma-separated)</label>
          {DAYS.map(d => (
            <div key={d} style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
              <span style={{ width: 40, textTransform: 'capitalize' }}>{d}</span>
              <input style={field} value={(edit.times[d] ?? []).join(', ')} onChange={e => set({ times: { ...edit.times, [d]: e.target.value.split(/[,\s]+/).filter(Boolean) } })} />
            </div>
          ))}
          <label style={label}>{edit.kind === 'TABLE' ? 'Tables per time' : 'Places per time'}</label>
          <input style={field} inputMode="numeric" value={edit.placesPerTime} onChange={e => set({ placesPerTime: Number(e.target.value) || 1 })} />
          {edit.kind === 'TABLE' && (<><label style={label}>People per table</label><input style={field} inputMode="numeric" value={edit.tableSize ?? 4} onChange={e => set({ tableSize: Number(e.target.value) || 4 })} /></>)}
          <label style={label}>Largest party</label>
          <input style={field} inputMode="numeric" value={edit.partyMax} onChange={e => set({ partyMax: Number(e.target.value) || 1 })} />
          <label style={label}>Confirm</label>
          <div style={{ display: 'flex', gap: 6 }}>{(['INSTANT', 'REQUEST'] as const).map(k => <button key={k} className={`chip ${edit.confirmMode === k ? 'active' : ''}`} onClick={() => set({ confirmMode: k })}>{k === 'INSTANT' ? 'Instantly' : 'On request'}</button>)}</div>
          <label style={label}>Payment</label>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>{(['FREE', 'PAY_NOW', 'DEPOSIT', 'AT_PLACE'] as const).map(k => <button key={k} className={`chip ${edit.payment === k ? 'active' : ''}`} onClick={() => set({ payment: k })}>{{ FREE: 'Free', PAY_NOW: 'Pay now', DEPOSIT: 'Deposit', AT_PLACE: 'Pay at the place' }[k]}</button>)}</div>
          {edit.payment !== 'FREE' && (<><label style={label}>Price (US$){edit.perPerson ? ' per person' : ''}</label><input style={field} inputMode="decimal" value={edit.priceCents / 100} onChange={e => set({ priceCents: Math.round(Number(e.target.value) * 100) || 0 })} /></>)}
          {edit.payment === 'DEPOSIT' && (<><label style={label}>Deposit (%)</label><input style={field} inputMode="numeric" value={edit.depositBps / 100} onChange={e => set({ depositBps: Math.round(Number(e.target.value) * 100) || 0 })} /></>)}
          <label style={label}>Cancellation rule</label>
          <div style={{ display: 'flex', gap: 6 }}>{(['FLEXIBLE', 'STANDARD', 'STRICT'] as const).map(k => <button key={k} className={`chip ${edit.rule === k ? 'active' : ''}`} onClick={() => set({ rule: k })}>{k.toLowerCase()}</button>)}</div>
          <label style={label}>Closed days (YYYY-MM-DD, comma-separated)</label>
          <input style={field} value={edit.closedDays.join(', ')} onChange={e => set({ closedDays: e.target.value.split(/[,\s]+/).filter(Boolean) })} />
          <label className="card" style={{ display: 'flex', justifyContent: 'space-between', padding: 12, marginTop: 12 }}><span>Taking bookings</span><input type="checkbox" checked={edit.active} onChange={e => set({ active: e.target.checked })} /></label>
          <div style={{ display: 'flex', gap: 8, marginTop: 16 }}>
            <button className="btn btn-primary" onClick={() => save()}>Save</button>
            <button className="btn" onClick={() => setEdit(null)}>Back</button>
          </div>
        </section>
      )}
    </main>
  )
}
