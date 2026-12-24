'use client'

// Bookings settings (Spec 3 Availability, redesign "Bookings settings"):
// what guests can book — tables, experiences, rides. Set once: how guests
// book (instant or I approve each one), bookable times, places per time,
// largest party, how far ahead, payment and the cancellation rule. A change
// that would overbook warns first; existing bookings always stay.
import { useEffect, useMemo, useState } from 'react'
import { errorText } from '@/lib/errors'
import Icon from '@/lib/icons'
import { Button, Chip, Chips, EmptyState, ErrorBox, Field, IconButton, List, ListRow, NoAccess, Segmented, Sheet, SkeletonList, ToggleRow } from '@/components/ui'
import { apiJson, useBiz, MoneyField, PageHead } from '../../biz-ui'

const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const
const DAY_TEXT: Record<string, string> = { mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu', fri: 'Fri', sat: 'Sat', sun: 'Sun' }
interface Bookable { id: string; kind: string; name: string; times: Record<string, string[]>; placesPerTime: number; countBy: string; tableSize: number | null; partyMax: number; minAheadHours: number | null; maxAheadDays: number; confirmMode: string; payment: string; depositBps: number; priceCents: number; perPerson: boolean; rule: string; closedDays: string[]; active: boolean }
type Draft = Omit<Bookable, 'id'> & { id?: string }

const blank: Draft = { kind: 'TABLE', name: 'Tables', times: Object.fromEntries(DAYS.map(d => [d, ['18:00', '18:30', '19:00', '19:30', '20:00', '20:30', '21:00']])), placesPerTime: 6, countBy: 'TABLES', tableSize: 4, partyMax: 8, minAheadHours: null, maxAheadDays: 180, confirmMode: 'INSTANT', payment: 'FREE', depositBps: 0, priceCents: 0, perPerson: true, rule: 'STANDARD', closedDays: [], active: true }

const RULES = [
  { value: 'FLEXIBLE', title: 'Flexible', sub: 'Full refund up to 24 h before' },
  { value: 'STANDARD', title: 'Standard', sub: 'Full refund 48 h before, half after' },
  { value: 'STRICT', title: 'Strict', sub: 'Half refund up to 7 days before' },
] as const

const toMin = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + m }
const fromMin = (n: number) => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`
const ampm = (t: string) => { const [h, m] = t.split(':').map(Number); return `${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h < 12 ? 'am' : 'pm'}` }

/** "Every 30 min, 11 am – 9 pm" (or the days, when they differ). */
function timesText(times: Record<string, string[]>, withDays = true): string {
  const open = DAYS.filter(d => (times[d] ?? []).length)
  if (!open.length) return 'No times set'
  const sample = [...(times[open[0]] ?? [])].sort()
  const gaps = sample.slice(1).map((t, i) => toMin(t) - toMin(sample[i]))
  const step = gaps.length && gaps.every(g => g === gaps[0]) ? `Every ${gaps[0] >= 60 && gaps[0] % 60 === 0 ? `${gaps[0] / 60} h` : `${gaps[0]} min`}, ` : ''
  const same = open.every(d => (times[d] ?? []).slice().sort().join() === sample.join())
  const days = open.length === 7 || !withDays ? '' : ` · ${open.map(d => DAY_TEXT[d]).join(', ')}`
  return same ? `${step}${ampm(sample[0])} – ${ampm(sample[sample.length - 1])}${days}` : `${open.length} days, times differ`
}

export default function BookingsSettings({ params }: { params: { id: string } }) {
  const { biz, can } = useBiz()
  const [list, setList] = useState<Bookable[] | null>(null)
  const [pick, setPick] = useState<string | 'new' | null>(null)
  const [edit, setEdit] = useState<Draft | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [sheet, setSheet] = useState<'times' | 'ahead' | null>(null)
  const canEdit = can('edit_listing')

  const load = async () => { const r = await apiJson<{ bookables: Bookable[] }>(`/api/biz/${params.id}/bookables`); setList(r.bookables); return r.bookables }
  useEffect(() => {
    if (!biz || !can('bookings')) return
    load().then(l => { if (l[0]) { setPick(l[0].id); setEdit({ ...l[0] }) } }).catch(e => setError(errorText(e, 'en')))
  }, [biz]) // eslint-disable-line react-hooks/exhaustive-deps

  const saved = useMemo(() => list?.find(b => b.id === pick), [list, pick])
  const dirty = !!edit && (!edit.id || JSON.stringify({ ...saved }) !== JSON.stringify({ ...saved, ...edit }))
  const set = (patch: Partial<Draft>) => setEdit(d => (d ? { ...d, ...patch } : d))

  const choose = (id: string | 'new') => {
    setPick(id); setMsg(null)
    setEdit(id === 'new' ? { ...blank, name: list?.length ? '' : 'Tables' } : { ...list!.find(b => b.id === id)! })
  }

  const save = async (confirm = false): Promise<void> => {
    if (!edit) return
    const { id, ...body } = edit
    const payload = { ...body, countBy: body.kind === 'TABLE' ? 'TABLES' : 'PEOPLE', tableSize: body.kind === 'TABLE' ? body.tableSize ?? 4 : null }
    setBusy(true); setMsg(null)
    try {
      if (id) await apiJson(`/api/biz/${params.id}/bookables/${id}`, { method: 'PATCH', body: { ...payload, confirm } })
      else {
        const r = await apiJson<{ bookable: Bookable }>(`/api/biz/${params.id}/bookables`, { body: payload })
        setPick(r.bookable.id)
      }
      const l = await load()
      const now = l.find(b => b.id === (id ?? l[l.length - 1]?.id))
      if (now) setEdit({ ...now })
      setMsg('Saved. Bookings already made stay as they are.')
    } catch (e) {
      const err = e as { code?: string }
      if (err.code === 'OVERBOOK' && window.confirm(`${errorText(e, 'en')}\n\nSave anyway? Bookings already made stay.`)) return save(true)
      setMsg(errorText(e, 'en'))
    } finally { setBusy(false) }
  }

  if (!biz) return null
  if (!can('bookings')) return <NoAccess />

  const tables = edit?.kind === 'TABLE'
  const step = (key: 'placesPerTime' | 'partyMax' | 'tableSize', title: string, min: number, max: number) => {
    const v = (edit?.[key] as number | null) ?? min
    return (
      <ListRow title={title} trail={<span className="biz-stepper">
        <IconButton icon="minus" size="sm" label={`Less: ${title}`} disabled={!canEdit || v <= min} onClick={() => set({ [key]: Math.max(min, v - 1) })} />
        <b className="ui-num" aria-live="polite">{v}</b>
        <IconButton icon="plus" size="sm" label={`More: ${title}`} disabled={!canEdit || v >= max} onClick={() => set({ [key]: Math.min(max, v + 1) })} />
      </span>} />
    )
  }

  return (
    <div className="ui-stack" style={{ maxWidth: 640, gap: 16 }}>
      <PageHead back={`/biz/${params.id}/calendar`} title="Bookings settings" />
      {error && !list && <ErrorBox text={error} onRetry={() => { setError(null); load().catch(e => setError(errorText(e, 'en'))) }} />}
      {!list && !error && <SkeletonList rows={5} />}
      {list && (list.length > 0 || pick === 'new') && (
        <Chips scroll label="What guests book">
          {list.map(b => <Chip key={b.id} on={pick === b.id} onClick={() => choose(b.id)}>{b.name}{b.active ? '' : ' · off'}</Chip>)}
          {canEdit && <Chip icon="plus" on={pick === 'new'} onClick={() => choose('new')}>Add</Chip>}
        </Chips>
      )}
      {list && list.length === 0 && pick !== 'new' && (
        <EmptyState icon="calendar" title="Nothing bookable yet" text="Guests see Call or Message instead of Book. Add your tables, a tour or a ride."
          action={canEdit ? <Button icon="plus" onClick={() => choose('new')}>Add something bookable</Button> : undefined} />
      )}
      {edit && (
        <fieldset disabled={!canEdit || busy} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }} className="ui-stack">
          {!edit.id && (
            <>
              <Segmented label="What" value={edit.kind as 'TABLE' | 'EXPERIENCE' | 'RIDE'} onChange={k => set({ kind: k, name: edit.name || { TABLE: 'Tables', EXPERIENCE: 'Tour', RIDE: 'Ride' }[k] })}
                options={[{ value: 'TABLE', label: 'Tables' }, { value: 'EXPERIENCE', label: 'An experience' }, { value: 'RIDE', label: 'A ride' }]} />
              <Field label="Name guests see" value={edit.name} maxLength={120} onChange={e => set({ name: e.target.value })} />
            </>
          )}
          <p className="ui-eyebrow">How guests book</p>
          <Segmented label="How guests book" value={edit.confirmMode as 'INSTANT' | 'REQUEST'} onChange={v => set({ confirmMode: v })} options={[{ value: 'INSTANT', label: 'Instant' }, { value: 'REQUEST', label: 'I approve each one' }]} />
          <List>
            <ListRow title="Bookable times" sub={timesText(edit.times)} chevron onClick={canEdit ? () => setSheet('times') : undefined} />
            {step('placesPerTime', tables ? 'Tables per time' : 'Places per time', 1, 1000)}
            {tables && step('tableSize', 'People per table', 1, 50)}
            {step('partyMax', 'Largest party', 1, 100)}
            <ListRow title="Book ahead" sub={`At least ${edit.minAheadHours ?? 2} ${edit.minAheadHours === 1 ? 'hour' : 'hours'}, up to ${edit.maxAheadDays} days`} chevron onClick={canEdit ? () => setSheet('ahead') : undefined} />
          </List>
          <p className="ui-eyebrow">Payment when booking</p>
          <Segmented label="Payment when booking" value={edit.payment as 'FREE' | 'DEPOSIT' | 'PAY_NOW' | 'AT_PLACE'} onChange={v => set({ payment: v })}
            options={[{ value: 'FREE', label: 'Free' }, { value: 'DEPOSIT', label: 'Deposit' }, { value: 'PAY_NOW', label: 'Full' }, { value: 'AT_PLACE', label: 'At your place' }]} />
          {edit.payment !== 'FREE' && (
            <div className="ui-grid c2">
              <MoneyField label={`Price${edit.perPerson ? ' per person' : ''}`} usd={edit.priceCents ? edit.priceCents / 100 : null} onUsd={usd => set({ priceCents: Math.max(0, Math.round((usd ?? 0) * 100)) })} />
              {edit.payment === 'DEPOSIT' && <Field label="Deposit (%)" inputMode="numeric" value={edit.depositBps ? String(edit.depositBps / 100) : ''} onChange={e => set({ depositBps: Math.min(10000, Math.round(Number(e.target.value.replace(/[^\d.]/g, '')) * 100) || 0) })} />}
            </div>
          )}
          <p className="ui-eyebrow">If guests cancel</p>
          <List>
            {RULES.map(r => <ListRow key={r.value} title={r.title} sub={r.sub} onClick={canEdit ? () => set({ rule: r.value }) : undefined} selected={edit.rule === r.value}
              trail={edit.rule === r.value ? <span style={{ color: 'var(--rum-text)' }}><Icon name="check" size={20} /></span> : <span />} />)}
          </List>
          <List><ToggleRow title="Taking bookings" sub={edit.active ? 'Guests can book this' : 'Hidden from guests'} checked={edit.active} disabled={!canEdit} onChange={v => set({ active: v })} /></List>
          {msg && <p role="status" className="ui-sub">{msg}</p>}
          {canEdit && (dirty || !edit.id) && (
            <div className="ui-hstack" style={{ position: 'sticky', bottom: 12 }}>
              <Button className="ui-grow" loading={busy} disabled={!edit.name.trim()} onClick={() => save()}>{edit.id ? 'Save changes' : 'Add'}</Button>
              <Button variant="quiet" onClick={() => edit.id ? setEdit({ ...saved! }) : list?.[0] ? choose(list[0].id) : setEdit(null)}>Cancel</Button>
            </div>
          )}
        </fieldset>
      )}
      {edit && <TimesSheet open={sheet === 'times'} onClose={() => setSheet(null)} times={edit.times} onSave={times => { set({ times }); setSheet(null) }} />}
      {edit && (
        <Sheet open={sheet === 'ahead'} onClose={() => setSheet(null)} title="Book ahead">
          <div className="ui-stack">
            <Field label="At least (hours before)" inputMode="numeric" value={String(edit.minAheadHours ?? 2)} onChange={e => set({ minAheadHours: Math.min(720, Number(e.target.value.replace(/\D/g, '')) || 0) })} />
            <Field label="Up to (days ahead)" inputMode="numeric" value={String(edit.maxAheadDays)} onChange={e => set({ maxAheadDays: Math.min(730, Math.max(1, Number(e.target.value.replace(/\D/g, '')) || 1)) })} />
            <Button block onClick={() => setSheet(null)}>Done</Button>
          </div>
        </Sheet>
      )}
    </div>
  )
}

/** Each day's bookable times: fill a day from a start, an end and a gap, or turn it off. */
function TimesSheet({ open, onClose, times, onSave }: { open: boolean; onClose: () => void; times: Record<string, string[]>; onSave: (t: Record<string, string[]>) => void }) {
  const [draft, setDraft] = useState(times)
  const [days, setDays] = useState<string[]>([...DAYS])
  const [from, setFrom] = useState('11:00')
  const [to, setTo] = useState('21:00')
  const [gap, setGap] = useState('30')
  useEffect(() => { if (open) setDraft(times) }, [open, times])
  const fill = () => {
    const a = toMin(from), b = toMin(to), g = Number(gap)
    if (!(g > 0) || b < a) return
    const list: string[] = []
    for (let m = a; m <= b && list.length < 96; m += g) list.push(fromMin(m))
    setDraft(d => ({ ...d, ...Object.fromEntries(days.map(x => [x, list])) }))
  }
  return (
    <Sheet open={open} onClose={onClose} title="Bookable times" sub="Jamaica time. Bookings already made stay."
      footer={<Button block onClick={() => onSave(draft)}>Done</Button>}>
      <div className="ui-stack">
        <Chips label="Days">{DAYS.map(d => <Chip key={d} size="sm" on={days.includes(d)} onClick={() => setDays(x => x.includes(d) ? x.filter(y => y !== d) : [...x, d])}>{DAY_TEXT[d]}</Chip>)}</Chips>
        <div className="ui-grid c3">
          <Field label="From" type="time" value={from} onChange={e => setFrom(e.target.value)} />
          <Field label="To" type="time" value={to} onChange={e => setTo(e.target.value)} />
          <Field label="Every (min)" inputMode="numeric" value={gap} onChange={e => setGap(e.target.value.replace(/\D/g, ''))} />
        </div>
        <div className="ui-hstack">
          <Button variant="quiet" className="ui-grow" onClick={fill}>Set these days</Button>
          <Button variant="quiet" className="ui-grow" onClick={() => setDraft(d => ({ ...d, ...Object.fromEntries(days.map(x => [x, [] as string[]])) }))}>Closed these days</Button>
        </div>
        <List>
          {DAYS.map(d => <ListRow key={d} title={DAY_TEXT[d]} sub={(draft[d] ?? []).length ? timesText({ [d]: draft[d] }, false) : 'Closed'} />)}
        </List>
      </div>
    </Sheet>
  )
}
