'use client'

// The Listing editor's parts (redesign "Listing" and "Web · Listing
// editor"): photos, about, labels, hours, menu, Dish of the Day and the live
// guest preview. Web shows them as cards beside the preview; a phone opens
// each from the Listing summary in a sheet.
import { useEffect, useRef, useState } from 'react'
import { uploadPhoto } from '@/lib/api-client'
import { errorText } from '@/lib/errors'
import Icon from '@/lib/icons'
import { DIETARY_TAGS } from '@/lib/dietary'
import { Button, Chip, Chips, EmptyState, Field, IconButton, List, ListRow, Segmented, Sheet, StatusTag, TextArea, Toggle, type Tone } from '@/components/ui'
import { apiJson, useMoney, MoneyField } from './biz-ui'
import type { Business } from './biz-client'
import SafeImg from '@/components/SafeImg'

export const LABELS: Record<string, string> = {
  street_food: 'Street food', sit_down: 'Sit-down', activity: 'Activity', nightlife: 'Nightlife', craft: 'Craft', beach_bar: 'Beach bar', rum_bar: 'Rum bar',
  tour: 'Tour', water_sports: 'Water sports', wellness: 'Wellness', coffee: 'Coffee', seafood: 'Seafood', vegetarian: 'Vegetarian options', live_music: 'Live music',
}
export const labelText = (l: string) => LABELS[l] ?? l.replace(/_/g, ' ').replace(/^./, c => c.toUpperCase())
const DIET_TEXT: Record<string, string> = { VEGETARIAN: 'Vegetarian', VEGAN: 'Vegan', SEAFOOD: 'Seafood', HALAL: 'Halal', GLUTEN_FREE: 'Gluten-free' }
const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const
const DAY_TEXT: Record<string, string> = { mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday', sun: 'Sunday' }
export const ABOUT_MAX = 300

export interface MenuItem { id: string; name: string; description: string | null; price: number | null; imageUrl: string | null; dietaryTags: string[]; section: string | null; sortOrder: number; available: boolean }
export interface Dish { name?: string; price?: number | null; imageUrl?: string | null; note?: string | null }
export interface Deal { id: string; deal: string; expires: string; live: boolean; claimed: number; used: number }

/** The fields edited together and saved with Save changes. */
export type Draft = Pick<Business, 'name' | 'description' | 'images' | 'labels' | 'hours' | 'priceRange' | 'phone' | 'adultOnly' | 'acceptsReservations'>
export const draftOf = (b: Business): Draft => ({
  name: String((b.pendingChanges as { name?: string } | null)?.name ?? b.name), description: b.description, images: b.images, labels: b.labels,
  hours: b.hours, priceRange: b.priceRange, phone: b.phone, adultOnly: b.adultOnly, acceptsReservations: b.acceptsReservations,
})

export function stateTag(state: string): { text: string; tone: Tone } {
  return ({ LIVE: { text: 'Live', tone: 'ok' }, APPLIED: { text: 'In review', tone: 'due' }, APPROVED: { text: 'Approved', tone: 'due' }, PAUSED: { text: 'Paused', tone: 'due' }, DECLINED: { text: 'Not approved', tone: 'bad' }, REMOVED: { text: 'Removed', tone: 'bad' } } as Record<string, { text: string; tone: Tone }>)[state] ?? { text: state, tone: 'here' }
}

/** Page strength: what makes guests pick a place, each worth the same. */
export function strength(b: Business, menu: MenuItem[]): { pct: number; next: string | null; nextPct: number } {
  const steps: Array<[boolean, string]> = [
    [b.images.length >= 3, 'Add at least 3 photos'],
    [b.description.trim().length >= 40, 'Say what guests should know'],
    [b.labels.length >= 2, 'Pick your labels'],
    [!!b.hours && Object.values(b.hours).some(d => d.length), 'Set your opening hours'],
    [menu.length > 0 || !!b.priceRange, 'Add your menu and prices'],
    [!!b.dishOfDay?.name, 'Add a Dish of the Day'],
    [(b.videos ?? []).length > 0, 'Add a short video'],
  ]
  const done = steps.filter(s => s[0]).length
  return { pct: Math.round((done / steps.length) * 100), next: steps.find(s => !s[0])?.[1] ?? null, nextPct: Math.round((Math.min(steps.length, done + 1) / steps.length) * 100) }
}

/** Photos: the first is the cover. Move, remove, add. */
export function PhotosEditor({ images, onChange }: { images: string[]; onChange: (images: string[]) => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const move = (i: number, by: number) => { const next = [...images]; const [x] = next.splice(i, 1); next.splice(Math.max(0, Math.min(next.length, i + by)), 0, x); onChange(next) }
  const add = async (files: FileList | null) => {
    if (!files?.length) return
    setBusy(true); setError(null)
    try { const urls: string[] = []; for (const f of Array.from(files).slice(0, 30 - images.length)) urls.push(await uploadPhoto(f, 'vendors')); onChange([...images, ...urls]) }
    catch (e) { setError(errorText(e, 'en')) } finally { setBusy(false); if (input.current) input.current.value = '' }
  }
  return (
    <div className="ui-stack" style={{ gap: 10 }}>
      <div className="biz-photos">
        {images.map((src, i) => (
          <div key={src} className="biz-photo">
            <SafeImg src={src} alt={i === 0 ? 'Cover photo' : `Photo ${i + 1}`} loading="eager" />
            {i === 0 && <span className="ui-tag dark biz-photo-tag">Cover</span>}
            <div className="biz-photo-tools">
              {i > 0 && <IconButton size="sm" icon="chevronLeft" label={i === 1 ? 'Make this the cover' : 'Move earlier'} onClick={() => move(i, -1)} />}
              <IconButton size="sm" icon="trash" label="Remove photo" onClick={() => onChange(images.filter(x => x !== src))} />
            </div>
          </div>
        ))}
        {images.length < 30 && (
          <button type="button" className="biz-photo biz-photo-add" onClick={() => input.current?.click()} disabled={busy} aria-label="Add photos">
            <Icon name={busy ? 'clock' : 'plus'} size={22} /><span>{busy ? 'Adding…' : 'Add'}</span>
          </button>
        )}
      </div>
      <input ref={input} type="file" accept="image/*" multiple hidden onChange={e => void add(e.target.files)} />
      {error && <p role="alert" className="ui-field-error">{error}</p>}
    </div>
  )
}

export function AboutEditor({ d, set, pending }: { d: Draft; set: (p: Partial<Draft>) => void; pending?: boolean }) {
  return (
    <div className="ui-stack">
      <Field label="Name" value={d.name} maxLength={80} onChange={e => set({ name: e.target.value })} hint={pending ? 'ETA checks a new name before guests see it.' : undefined} />
      <TextArea label={`What guests should know · ${d.description.length} of ${Math.max(ABOUT_MAX, d.description.length)}`} value={d.description} rows={4}
        maxLength={Math.max(ABOUT_MAX, d.description.length)} onChange={e => set({ description: e.target.value })} />
      <Segmented label="Price range" value={(d.priceRange || '$$') as '$' | '$$' | '$$$' | '$$$$'} onChange={v => set({ priceRange: v })} options={['$', '$$', '$$$', '$$$$'].map(p => ({ value: p as '$', label: p }))} />
      <Field label="Phone guests can call" type="tel" value={d.phone ?? ''} onChange={e => set({ phone: e.target.value })} />
      <List line>
        <div className="ui-row"><span className="ui-row-main"><span className="ui-row-title">18+ only</span><span className="ui-row-sub">Rum bars and adult-only places must turn this on.</span></span><Toggle label="18+ only" checked={d.adultOnly} onChange={v => set({ adultOnly: v })} /></div>
        <div className="ui-row"><span className="ui-row-main"><span className="ui-row-title">Take reservations</span><span className="ui-row-sub">Guests see Book on your page.</span></span><Toggle label="Take reservations" checked={d.acceptsReservations} onChange={v => set({ acceptsReservations: v })} /></div>
      </List>
    </div>
  )
}

export function LabelsEditor({ labels, onChange }: { labels: string[]; onChange: (l: string[]) => void }) {
  return (
    <div className="ui-stack" style={{ gap: 10 }}>
      <p className="ui-small">Every one that fits. Labels put you in smart packages and Near you now.</p>
      <Chips label="Labels">
        {Object.keys(LABELS).map(l => {
          const on = labels.includes(l)
          return <Chip key={l} on={on} icon={on ? 'check' : undefined} onClick={() => onChange(on ? labels.filter(x => x !== l) : [...labels, l])}>{labelText(l)}</Chip>
        })}
      </Chips>
    </div>
  )
}

export function HoursEditor({ hours, onChange }: { hours: Draft['hours']; onChange: (h: Draft['hours']) => void }) {
  const h = hours ?? {}
  const setDay = (d: string, v: [string, string][]) => onChange({ ...h, [d]: v })
  return (
    <List>
      {DAYS.map(d => {
        const r = h[d]?.[0]
        return (
          <div key={d} className="ui-row" style={{ flexWrap: 'wrap', gap: 10 }}>
            <span className="ui-row-main" style={{ minWidth: 110 }}><span className="ui-row-title">{DAY_TEXT[d]}</span>{!r && <span className="ui-row-sub">Closed</span>}</span>
            {r && <span className="ui-hstack" style={{ gap: 6 }}>
              <input className="ui-input" type="time" aria-label={`${DAY_TEXT[d]} opens`} value={r[0]} onChange={e => setDay(d, [[e.target.value, r[1]], ...(h[d] ?? []).slice(1)])} style={{ width: 120 }} />
              <span className="ui-small">to</span>
              <input className="ui-input" type="time" aria-label={`${DAY_TEXT[d]} closes`} value={r[1]} onChange={e => setDay(d, [[r[0], e.target.value], ...(h[d] ?? []).slice(1)])} style={{ width: 120 }} />
            </span>}
            <Toggle label={`Open ${DAY_TEXT[d]}`} checked={!!r} onChange={v => setDay(d, v ? [['11:00', '22:00']] : [])} />
          </div>
        )
      })}
    </List>
  )
}

/** The menu: add, change, mark sold out, reorder, remove. Saves as you go. */
export function MenuEditor({ vendorId, items, setItems }: { vendorId: string; items: MenuItem[]; setItems: (i: MenuItem[]) => void }) {
  const money = useMoney()
  const [edit, setEdit] = useState<Partial<MenuItem> | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const patch = async (id: string, body: Partial<MenuItem>) => {
    setError(null)
    try { const r = await apiJson<{ item: MenuItem }>(`/api/biz/${vendorId}/menu/${id}`, { method: 'PATCH', body }); setItems(items.map(i => i.id === id ? r.item : i)) }
    catch (e) { setError(errorText(e, 'en')) }
  }
  const move = async (i: number, by: number) => {
    const next = [...items]; const [x] = next.splice(i, 1); next.splice(i + by, 0, x); setItems(next)
    try { const r = await apiJson<{ items: MenuItem[] }>(`/api/biz/${vendorId}/menu`, { method: 'PUT', body: { order: next.map(n => n.id) } }); setItems(r.items) } catch (e) { setError(errorText(e, 'en')) }
  }
  const save = async () => {
    if (!edit?.name?.trim()) return
    setBusy(true); setError(null)
    const body = { name: edit.name.trim(), description: edit.description?.trim() || null, price: edit.price ?? null, imageUrl: edit.imageUrl ?? null, dietaryTags: edit.dietaryTags ?? [], available: edit.available ?? true }
    try {
      if (edit.id) { const r = await apiJson<{ item: MenuItem }>(`/api/biz/${vendorId}/menu/${edit.id}`, { method: 'PATCH', body }); setItems(items.map(i => i.id === edit.id ? r.item : i)) }
      else { const r = await apiJson<{ item: MenuItem }>(`/api/biz/${vendorId}/menu`, { body }); setItems([...items, r.item]) }
      setEdit(null)
    } catch (e) { setError(errorText(e, 'en')) } finally { setBusy(false) }
  }
  const remove = async () => {
    if (!edit?.id || !window.confirm(`Take ${edit.name} off the menu?`)) return
    setBusy(true)
    try { await apiJson(`/api/biz/${vendorId}/menu/${edit.id}`, { method: 'DELETE' }); setItems(items.filter(i => i.id !== edit.id)); setEdit(null) }
    catch (e) { setError(errorText(e, 'en')) } finally { setBusy(false) }
  }
  return (
    <div className="ui-stack" style={{ gap: 10 }}>
      {items.length === 0
        ? <EmptyState compact icon="list" title="No menu yet" text="Guests see your dishes and prices, and you can make a bill from them." action={<Button size="md" icon="plus" onClick={() => setEdit({ available: true, dietaryTags: [] })}>Add item</Button>} />
        : <List>
            {items.map((i, n) => (
              <div key={i.id} className="ui-row" style={{ gap: 10 }}>
                <span className="biz-reorder">
                  <IconButton size="sm" clear icon="arrowUp" label={`Move ${i.name} up`} disabled={n === 0} onClick={() => void move(n, -1)} />
                </span>
                {i.imageUrl ? <img src={i.imageUrl} alt="" className="biz-thumb" /> : <span className="biz-thumb" aria-hidden="true" />}
                <button type="button" className="ui-row-main biz-rowbtn" onClick={() => setEdit({ ...i })}>
                  <span className="ui-row-title">{i.name}</span>
                  <span className="ui-row-sub">{[i.dietaryTags.map(t => DIET_TEXT[t] ?? t).join(', '), i.description].filter(Boolean).join(' · ') || (i.available ? 'On the menu' : 'Sold out')}</span>
                </button>
                <b className="ui-num">{i.price != null ? money(Math.round(i.price * 100)) : '—'}</b>
                <Toggle label={`${i.name} available`} checked={i.available} onChange={v => void patch(i.id, { available: v })} />
              </div>
            ))}
          </List>}
      {error && <p role="alert" className="ui-field-error">{error}</p>}
      <Sheet open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? 'Change item' : 'Add item'}
        footer={<div className="ui-hstack"><Button className="ui-grow" loading={busy} disabled={!edit?.name?.trim()} onClick={() => void save()}>Save</Button>{edit?.id && <Button variant="quiet" onClick={() => void remove()}>Remove</Button>}</div>}>
        {edit && (
          <div className="ui-stack">
            <Field label="Name" value={edit.name ?? ''} maxLength={80} onChange={e => setEdit({ ...edit, name: e.target.value })} />
            <MoneyField label="Price" usd={edit.price ?? null} onUsd={price => setEdit({ ...edit, price })} hint={edit.price == null ? 'Leave empty to hide the price' : undefined} />
            <Field label="A few words" value={edit.description ?? ''} maxLength={300} onChange={e => setEdit({ ...edit, description: e.target.value })} />
            <Chips label="Diet">{DIETARY_TAGS.map(t => { const on = (edit.dietaryTags ?? []).includes(t); return <Chip key={t} size="sm" on={on} onClick={() => setEdit({ ...edit, dietaryTags: on ? edit.dietaryTags!.filter(x => x !== t) : [...(edit.dietaryTags ?? []), t] })}>{DIET_TEXT[t]}</Chip> })}</Chips>
            <PhotoField url={edit.imageUrl ?? null} onChange={imageUrl => setEdit({ ...edit, imageUrl })} />
          </div>
        )}
      </Sheet>
      {items.length > 0 && <Button variant="outline" size="md" icon="plus" onClick={() => setEdit({ available: true, dietaryTags: [] })}>Add item</Button>}
    </div>
  )
}

function PhotoField({ url, onChange }: { url: string | null; onChange: (u: string | null) => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)
  return (
    <div className="ui-hstack">
      {url ? <img src={url} alt="" className="biz-thumb lg" /> : <span className="biz-thumb lg" aria-hidden="true" />}
      <Button variant="quiet" size="md" loading={busy} onClick={() => input.current?.click()}>{url ? 'Change photo' : 'Add a photo'}</Button>
      {url && <Button variant="plain" size="md" onClick={() => onChange(null)}>Remove</Button>}
      <input ref={input} type="file" accept="image/*" hidden onChange={async e => {
        const f = e.target.files?.[0]; if (!f) return
        setBusy(true); setError(null)
        try { onChange(await uploadPhoto(f, 'vendors')) } catch (er) { setError(errorText(er, 'en')) } finally { setBusy(false) }
      }} />
      {error && <p role="alert" className="ui-field-error">{error}</p>}
    </div>
  )
}

/** Dish of the Day: shows first in Market for guests nearby, today. */
export function DishEditor({ vendorId, dish, onSaved, open, onClose }: { vendorId: string; dish: Dish | null; onSaved: (d: Dish | null) => void; open: boolean; onClose: () => void }) {
  const [d, setD] = useState<Dish>(dish ?? {})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => { if (open) { setD(dish ?? {}); setError(null) } }, [open, dish])
  const save = async () => {
    setBusy(true); setError(null)
    try { onSaved(await apiJson<Dish>(`/api/vendor-app/vendors/${vendorId}/dish`, { method: 'PUT', body: { name: d.name?.trim(), price: d.price ?? null, imageUrl: d.imageUrl ?? null, note: d.note?.trim() || null } })); onClose() }
    catch (e) { setError(errorText(e, 'en')) } finally { setBusy(false) }
  }
  const clear = async () => {
    setBusy(true)
    try { await apiJson(`/api/vendor-app/vendors/${vendorId}/dish`, { method: 'DELETE' }); onSaved(null); onClose() } catch (e) { setError(errorText(e, 'en')) } finally { setBusy(false) }
  }
  return (
    <Sheet open={open} onClose={onClose} title="Dish of the Day" sub="Shows first in Market for guests nearby, today."
      footer={<div className="ui-hstack"><Button className="ui-grow" loading={busy} disabled={!d.name?.trim()} onClick={() => void save()}>Save</Button>{dish?.name && <Button variant="quiet" onClick={() => void clear()}>No dish today</Button>}</div>}>
      <div className="ui-stack">
        <Field label="Dish" value={d.name ?? ''} maxLength={60} onChange={e => setD({ ...d, name: e.target.value })} />
        <MoneyField label="Price today" usd={d.price ?? null} onUsd={price => setD({ ...d, price })} />
        <Field label="A few words" placeholder="12 left · Till noon" value={d.note ?? ''} maxLength={30} onChange={e => setD({ ...d, note: e.target.value })} />
        <PhotoField url={d.imageUrl ?? null} onChange={imageUrl => setD({ ...d, imageUrl })} />
        {error && <p role="alert" className="ui-field-error">{error}</p>}
      </div>
    </Sheet>
  )
}

/** What guests see, as the draft stands. */
export function GuestPreview({ b, d, deal, items }: { b: Business; d: Draft; deal: Deal | null; items: MenuItem[] }) {
  const money = useMoney()
  const [as, setAs] = useState<'web' | 'phone'>('web')
  const slug = d.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  return (
    <div className="ui-stack" style={{ gap: 12 }}>
      <div className="ui-between">
        <span className="ui-eyebrow">Live preview · what guests see</span>
        <Segmented label="Preview as" value={as} onChange={setAs} options={[{ value: 'web', label: 'Web' }, { value: 'phone', label: 'Phone' }]} />
      </div>
      <div className={`biz-preview ${as}`} aria-label="Preview of your page">
        <div className="biz-preview-bar"><i /><i /><i /><span className="ui-small ui-trunc">eta.app/{b.city.toLowerCase().replace(/_/g, '-')}/{slug}</span></div>
        <div className="biz-preview-photos">
          {(d.images.length ? d.images.slice(0, as === 'web' ? 3 : 1) : [null]).map((src, i) => src ? <SafeImg key={src} src={src} alt="" /> : <span key={i} className="biz-preview-ph">Add photos</span>)}
        </div>
        <div className="ui-stack" style={{ gap: 8, padding: 16 }}>
          <b style={{ fontSize: 22, letterSpacing: '-.02em' }}>{d.name || 'Your name'}</b>
          <span className="ui-small">{[b.category.toLowerCase().replace(/_/g, ' ').replace(/^./, c => c.toUpperCase()), b.neighborhood, d.priceRange].filter(Boolean).join(' · ')}</span>
          {d.labels.length > 0 && <div className="ui-hstack" style={{ flexWrap: 'wrap', gap: 6 }}>{d.labels.slice(0, 6).map(l => <StatusTag key={l} tone="here">{labelText(l)}</StatusTag>)}</div>}
          {d.description && <p className="ui-sub" style={{ margin: 0 }}>{d.description}</p>}
          {deal && <div className="ui-card gold pad ui-between"><b>{deal.deal}</b><span className="ui-btn sm dark">Claim</span></div>}
          {items.filter(i => i.available).slice(0, 3).map(i => <div key={i.id} className="ui-between ui-sub"><span>{i.name}</span><b className="ui-num">{i.price != null ? money(Math.round(i.price * 100)) : ''}</b></div>)}
        </div>
      </div>
    </div>
  )
}
