'use client'

// Joining ETA (Spec 7, redesign "Join 1–5", "In review" and "Web · Join"):
// five short steps — what you do, where you are, about you, photos, get
// ready to be paid — saved on this device as you go, then In review. On the
// web the steps sit on the left and a preview of the guest card on the
// right. The application itself needs a pin, a phone, hours and one photo
// (the apply API); the money to-dos can wait until after.
import { APPROVAL_ORDER, MISSING_TEXT } from '../join-lib'
import { spotMedia } from '@/lib/spot-media'
import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { uploadPhoto } from '@/lib/api-client'
import { errorText } from '@/lib/errors'
import Icon from '@/lib/icons'
import { Button, Card, Skeleton, Chip, Chips, Field, IconButton, List, ListRow, Segmented, Select, Steps, StatusTag, useMe } from '@/components/ui'
import { apiJson } from '../biz-client'
import SafeImg from '@/components/SafeImg'

const TOWNS = ['NEGRIL', 'MONTEGO_BAY', 'OCHO_RIOS', 'KINGSTON', 'PORT_ANTONIO', 'TREASURE_BEACH', 'RUNAWAY_BAY', 'FALMOUTH', 'SAVANNA_LA_MAR', 'LUCEA', 'BLACK_RIVER', 'MANDEVILLE', 'ST_ANNS_BAY', 'DISCOVERY_BAY', 'PORT_MARIA', 'ORACABESSA', 'MAY_PEN', 'SPANISH_TOWN', 'PORT_ROYAL', 'MORANT_BAY']
const townText = (t: string) => t.replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, c => c.toUpperCase()).replace('St Anns', 'St Ann’s')
const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const
const TILES = [
  { key: 'VENDOR', title: 'Food, drink, shop, tour or ride', sub: 'Guests pay you with ETA and book you', icon: 'food' },
  { key: 'PROMOTER', title: 'Parties and events', sub: 'Sell tickets, run the door', icon: 'party' },
  { key: 'PARTNER', title: 'Hotel, villa or guesthouse', sub: 'Welcome your guests with ETA', icon: 'moon' },
] as const
// What fits you: the label guests filter by, and the kind of business it means.
const FITS: Array<{ key: string; text: string; label: string; category: string }> = [
  { key: 'street_food', text: 'Street food', label: 'street_food', category: 'FOOD' },
  { key: 'sit_down', text: 'Sit-down', label: 'sit_down', category: 'FOOD' },
  { key: 'bar', text: 'Bar', label: 'rum_bar', category: 'DRINKS' },
  { key: 'nightlife', text: 'Nightlife', label: 'nightlife', category: 'DRINKS' },
  { key: 'beach', text: 'Beach', label: 'beach_bar', category: 'BEACH' },
  { key: 'activity', text: 'Activity', label: 'activity', category: 'ACTIVITY' },
  { key: 'tour', text: 'Tour', label: 'tour', category: 'ACTIVITY' },
  { key: 'craft', text: 'Craft', label: 'craft', category: 'OTHER' },
  { key: 'wellness', text: 'Wellness', label: 'wellness', category: 'WELLNESS' },
  { key: 'ride', text: 'Ride', label: 'tour', category: 'TRANSPORT' },
]
const STEP_TITLE = ['What you do', 'Where you are', 'About you', 'Photos', 'Get ready to be paid']
const DRAFT_KEY = 'eta_biz_join'

interface Draft {
  step: number; types: string[]; city: string; neighborhood: string; pin: { lat: number; lng: number } | null
  name: string; fits: string[]; hoursMode: 'every' | 'weekdays' | 'custom'; days: string[]; open: string; close: string; phone: string
  photos: string[]; broughtBy: string
  /** The application, once sent (after step 2). */
  id?: string
}
const blank: Draft = { step: 0, types: ['VENDOR'], city: 'NEGRIL', neighborhood: '', pin: null, name: '', fits: [], hoursMode: 'every', days: [...DAYS], open: '11:00', close: '23:00', phone: '', photos: [], broughtBy: '' }
const ampm = (t: string) => { const [h, m] = t.split(':').map(Number); return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}` }

export default function Join() {
  const router = useRouter()
  const { me, ready } = useMe()
  const [d, setD] = useState<Draft>(blank)
  const [loaded, setLoaded] = useState(false)
  const [done, setDone] = useState<{ id: string; name: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [locating, setLocating] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const file = useRef<HTMLInputElement>(null)

  // Saved on this device as you go.
  useEffect(() => { try { const s = localStorage.getItem(DRAFT_KEY); if (s) setD({ ...blank, ...JSON.parse(s) }) } catch { /* none */ } setLoaded(true) }, [])
  useEffect(() => { if (loaded && !done) try { localStorage.setItem(DRAFT_KEY, JSON.stringify(d)) } catch { /* full */ } }, [d, loaded, done])

  const set = (p: Partial<Draft>) => setD(x => ({ ...x, ...p }))
  const go = (step: number) => { setError(null); set({ step }); window.scrollTo({ top: 0 }) }
  // Only the first two steps are needed to apply (plan decision 5); the rest
  // can come before approval, but what's typed must make sense.
  const phoneOk = !d.phone.trim() || d.phone.replace(/\D/g, '').length >= 7
  const ok = [
    d.types.length > 0,
    !!d.pin && d.neighborhood.trim().length >= 2,
    (!d.name.trim() || d.name.trim().length >= 2) && phoneOk && (d.hoursMode !== 'custom' || d.days.length > 0),
    true,
    true,
  ]
  const why = ['Pick what you do.', 'Drop the pin at your business and add your area.', 'Check your name and phone number, and pick at least one open day.', '', '']

  const locate = () => {
    setLocating(true); setError(null)
    navigator.geolocation.getCurrentPosition(
      p => { setLocating(false); set({ pin: { lat: p.coords.latitude, lng: p.coords.longitude } }) },
      () => { setLocating(false); setError('Allow location, standing at your business, to drop the pin.') },
      { enableHighAccuracy: true, timeout: 15000 },
    )
  }
  const addPhotos = async (files: FileList | null) => {
    if (!files?.length) return
    setUploading(true); setError(null)
    try { const urls: string[] = []; for (const f of Array.from(files).slice(0, 12)) urls.push(await uploadPhoto(f, 'vendors')); set({ photos: [...d.photos, ...urls] }) }
    catch (e) { setError(errorText(e, 'en')) } finally { setUploading(false); if (file.current) file.current.value = '' }
  }
  const hours = () => {
    const open = d.hoursMode === 'every' ? [...DAYS] : d.hoursMode === 'weekdays' ? ['mon', 'tue', 'wed', 'thu', 'fri'] : d.days
    return Object.fromEntries(DAYS.map(x => [x, open.includes(x) ? [[d.open, d.close]] : []]))
  }
  const category = () => (d.types.length === 1 && d.types[0] === 'PARTNER' ? 'ACCOMMODATION' : FITS.find(f => d.fits.includes(f.key))?.category ?? (d.types.includes('PROMOTER') ? 'DRINKS' : 'OTHER'))

  // Step 2 sends the application (a draft ETA reviews once the rest is in);
  // each later step saves onto it.
  const where = () => ({ city: d.city, neighborhood: d.neighborhood.trim(), lat: d.pin!.lat, lng: d.pin!.lng })
  const apply = async (): Promise<string | null> => {
    if (!me) { router.push(`/login?mode=signup&next=${encodeURIComponent('/biz/apply')}`); return null }
    if (d.id) { await apiJson(`/api/biz/${d.id}`, { method: 'PATCH', body: { neighborhood: where().neighborhood, lat: where().lat, lng: where().lng } }); return d.id }
    const r = await apiJson<{ business: { id: string; name: string } }>('/api/biz/apply', { body: {
      types: d.types, category: category(), ...where(), ...(d.broughtBy.trim() ? { broughtBy: d.broughtBy.trim() } : {}),
    } })
    set({ id: r.business.id })
    return r.business.id
  }
  const save = async (id: string, at: number) => {
    const labels = Array.from(new Set(FITS.filter(f => d.fits.includes(f.key)).map(f => f.label)))
    const body: Record<string, unknown> =
      at === 2 ? { ...(d.name.trim() ? { name: d.name.trim() } : {}), ...(labels.length ? { labels, category: category() } : {}), ...(d.phone.trim() ? { phone: d.phone.trim() } : {}), hours: hours() }
        : at === 3 ? (d.photos.length ? { images: d.photos.slice(0, 30) } : {})
          : (d.broughtBy.trim() ? { broughtBy: d.broughtBy.trim() } : {})
    if (Object.keys(body).length) await apiJson(`/api/biz/${id}`, { method: 'PATCH', body })
  }
  const finish = (id: string) => {
    try { localStorage.removeItem(DRAFT_KEY) } catch { /* none */ }
    setDone({ id, name: d.name.trim() || 'Your business' })
  }
  const advance = async (later = false) => {
    if (!ok[step]) { setError(why[step]); return }
    setBusy(true); setError(null)
    try {
      if (step === 0) { go(1); return }
      const id = step === 1 ? await apply() : d.id ?? await apply()
      if (!id) return
      if (step >= 2) await save(id, step)
      if (later || step === 4) finish(id)
      else go(step + 1)
    } catch (e) { setError(errorText(e, 'en')) } finally { setBusy(false) }
  }

  if (done) return <InReview id={done.id} name={done.name} />

  const step = d.step
  const next = () => void advance()
  const body = [
    // 1 · What you do
    <div key="1" className="ui-stack" style={{ gap: 14 }}>
      <p className="ui-eyebrow">Put your business on ETA</p>
      <h1 className="ui-t1 biz-h1">What does your business do?</h1>
      <p className="ui-sub">Pick all that fit. You can change this later.</p>
      <div className="ui-stack" style={{ gap: 10 }}>
        {TILES.map(t => {
          const on = d.types.includes(t.key)
          return (
            <button key={t.key} type="button" className="biz-tile" aria-pressed={on} onClick={() => set({ types: on ? d.types.filter(x => x !== t.key) : [...d.types, t.key] })}>
              <span className="biz-tile-ic"><Icon name={t.icon} size={22} /></span>
              <span className="ui-grow"><b>{t.title}</b><span className="ui-small">{t.sub}</span></span>
              <span className="biz-tile-check">{on && <Icon name="check" size={16} />}</span>
            </button>
          )
        })}
      </div>
      <p className="ui-small">About 5 minutes. ETA checks every business by call or visit.</p>
    </div>,
    // 2 · Where you are
    <div key="2" className="ui-stack" style={{ gap: 14 }}>
      <h1 className="ui-t1 biz-h1">Where can guests find you?</h1>
      <p className="ui-sub">Stand at your business and tap the button. We’ll drop the pin for you.</p>
      <div className="biz-pinmap" aria-hidden={!d.pin}>
        <span className="biz-pin" data-on={!!d.pin || undefined}><Icon name="mapPin" size={28} /></span>
        <span className="ui-tag dark biz-pin-tag">{d.pin ? `Pinned · ${d.pin.lat.toFixed(4)}, ${d.pin.lng.toFixed(4)}` : 'No pin yet'}</span>
      </div>
      <Button variant={d.pin ? 'quiet' : 'main'} icon="navigate" loading={locating} onClick={locate}>{d.pin ? 'Drop the pin again' : 'I’m at my business now'}</Button>
      <span className="ui-field-label">Town</span>
      <Chips label="Town">
        {TOWNS.slice(0, 3).map(t => <Chip key={t} on={d.city === t} onClick={() => set({ city: t })}>{townText(t)}</Chip>)}
        {!TOWNS.slice(0, 3).includes(d.city) && <Chip on>{townText(d.city)}</Chip>}
      </Chips>
      <Select label="More towns" value={d.city} onChange={e => set({ city: e.target.value })}>{TOWNS.map(t => <option key={t} value={t}>{townText(t)}</option>)}</Select>
      <Field label="Area" placeholder="West End" value={d.neighborhood} maxLength={80} onChange={e => set({ neighborhood: e.target.value })} />
    </div>,
    // 3 · About you
    <div key="3" className="ui-stack" style={{ gap: 14 }}>
      <h1 className="ui-t1 biz-h1">Tell guests about you</h1>
      <p className="ui-sub">Guests see this on your page. Keep it short.</p>
      <Field label="Business name" value={d.name} maxLength={80} onChange={e => set({ name: e.target.value })} />
      <span className="ui-field-label">What fits you? Pick as many as you like</span>
      <Chips label="What fits you">{FITS.map(f => { const on = d.fits.includes(f.key); return <Chip key={f.key} on={on} onClick={() => set({ fits: on ? d.fits.filter(x => x !== f.key) : [...d.fits, f.key] })}>{f.text}</Chip> })}</Chips>
      <span className="ui-small">These help ETA suggest you at the right time.</span>
      <span className="ui-field-label">Opening hours</span>
      <Segmented label="Opening hours" value={d.hoursMode} onChange={hoursMode => set({ hoursMode })} options={[{ value: 'every', label: 'Every day' }, { value: 'weekdays', label: 'Weekdays' }, { value: 'custom', label: 'Custom' }]} />
      {d.hoursMode === 'custom' && <Chips label="Days open">{DAYS.map(x => <Chip key={x} size="sm" on={d.days.includes(x)} onClick={() => set({ days: d.days.includes(x) ? d.days.filter(y => y !== x) : [...d.days, x] })}>{x[0].toUpperCase() + x.slice(1)}</Chip>)}</Chips>}
      <div className="ui-grid c2">
        <Field label="Opens" type="time" value={d.open} onChange={e => set({ open: e.target.value })} />
        <Field label="Closes" type="time" value={d.close} onChange={e => set({ close: e.target.value })} />
      </div>
      <Field label="Business phone" type="tel" placeholder="+1 876 555 0142" value={d.phone} maxLength={20} onChange={e => set({ phone: e.target.value })} />
    </div>,
    // 4 · Photos
    <div key="4" className="ui-stack" style={{ gap: 14 }}>
      <h1 className="ui-t1 biz-h1">Show guests your place</h1>
      <p className="ui-sub">One photo is enough to apply. Places with five or more get booked more.</p>
      <div className="biz-join-photos">
        {d.photos.map((src, i) => (
          <div key={src} className="biz-photo">
            <SafeImg src={src} alt={i === 0 ? 'Cover photo' : `Photo ${i + 1}`} />
            {i === 0 && <span className="ui-tag dark biz-photo-tag">Cover</span>}
            <div className="biz-photo-tools"><IconButton size="sm" icon="trash" label="Remove photo" onClick={() => set({ photos: d.photos.filter(x => x !== src) })} /></div>
          </div>
        ))}
        {['Front', 'Food', 'Inside', 'Your best dish', 'The view'].slice(d.photos.length).map((t, i) => (
          <button key={t} type="button" className="biz-photo biz-photo-add" onClick={() => file.current?.click()} disabled={uploading}>{i === 0 && <Icon name={uploading ? 'clock' : 'camera'} size={22} />}<span>{i === 0 && uploading ? 'Adding…' : t}</span></button>
        ))}
        <button type="button" className="biz-photo biz-photo-add" onClick={() => file.current?.click()} disabled={uploading}><Icon name="plus" size={20} /><span>Add</span></button>
      </div>
      <input ref={file} type="file" accept="image/*" multiple hidden onChange={e => void addPhotos(e.target.files)} />
      <List>
        <ListRow lead={<span className="biz-menu-ic"><Icon name="video" size={18} /></span>} title="Add a short video" sub="After you apply: Listing → Photos and videos" />
        <ListRow lead={<span className="biz-menu-ic"><Icon name="list" size={18} /></span>} title="Menu and prices" sub="After you apply: Listing → Menu" />
      </List>
    </div>,
    // 5 · Get ready to be paid
    <div key="5" className="ui-stack" style={{ gap: 14 }}>
      <h1 className="ui-t1 biz-h1">Get ready to be paid</h1>
      <p className="ui-sub">ETA pays you every Monday. We need these before your first payout, not before you apply.</p>
      <List>
        <ListRow lead={<span className="biz-num">1</span>} title="Your ID" sub="Passport or driver’s licence + selfie, in the ETA app → Settings → Privacy" trail={<StatusTag tone="due">To do</StatusTag>} />
        <ListRow lead={<span className="biz-num">2</span>} title="Bank account" sub="Where your weekly payout goes" trail={<StatusTag tone="due">To do</StatusTag>} />
        <ListRow lead={<span className="biz-num">3</span>} title="TRN" sub="Your tax number" trail={<StatusTag tone="due">To do</StatusTag>} />
        <ListRow lead={<span className="biz-num">4</span>} title="The vendor agreement" sub="5% per sale, paid every Monday. Plain words, 2 min read" trail={<StatusTag tone="due">To do</StatusTag>} href="/vendor-agreement" />
      </List>
      <div className="ui-card pad ui-hstack"><Icon name="shield" size={20} /><p className="ui-sub" style={{ margin: 0 }}>Your ID and bank details are encrypted, and only you can change them.</p></div>
      <Field label="Who brought you in? (partner code, optional)" value={d.broughtBy} maxLength={60} onChange={e => set({ broughtBy: e.target.value })} />
      {ready && !me && <p className="ui-sub">Next you’ll sign in or make an ETA account. Your answers stay on this phone.</p>}
    </div>,
  ][step]

  return (
    <div className="biz-join">
      <aside className="biz-join-side ui-wide-only">
        <img src={spotMedia('westEnd').photo} alt="" />
        <div className="biz-join-side-in">
          <b className="biz-join-brand">ETA <span>for businesses</span></b>
          <h2>Five steps. About 10 minutes.</h2>
          <ol>
            {STEP_TITLE.map((t, i) => (
              <li key={t} data-state={i < step ? 'done' : i === step ? 'now' : undefined}>
                <button type="button" onClick={() => (i <= step || ok.slice(0, i).every(Boolean)) && go(i)}>
                  <span className="biz-num">{i < step ? <Icon name="check" size={14} /> : i + 1}</span>
                  <span><b>{t}</b>{i < step && <span className="ui-small">{[d.types.map(x => TILES.find(y => y.key === x)?.title.split(',')[0]).join(', '), `${d.neighborhood || '—'}, ${townText(d.city)}`, d.name, `${d.photos.length} photos`, ''][i]}</span>}</span>
                </button>
              </li>
            ))}
          </ol>
          <span className="ui-small">Saved as you go. Only the first two steps are needed to apply.</span>
        </div>
      </aside>

      <main className="biz-join-main">
        <div className="biz-join-top">
          {step > 0 ? <IconButton icon="back" label="Back" onClick={() => go(step - 1)} /> : <IconButton icon="close" label="Not now" href="/biz" />}
          <Steps total={5} at={step + 1} />
          <span className="ui-small">{step + 1} of 5</span>
        </div>
        <span className="ui-eyebrow ui-wide-only">Step {step + 1} of 5</span>
        {body}
        {error && <p role="alert" className="ui-field-error">{error}</p>}
        <div className="biz-join-actions">
          {step > 0 && <span className="ui-wide-only"><Button variant="quiet" onClick={() => go(step - 1)}>Back</Button></span>}
          <Button className="ui-grow" size="xl" loading={busy} onClick={next} kbd="↵">{step === 1 && !d.id ? (me || !ready ? 'Apply and continue' : 'Sign in to apply') : step === 4 ? 'Done' : 'Continue'}</Button>
        </div>
        {step === 1 && <p className="ui-small" style={{ textAlign: 'center' }}>That’s all ETA needs to start your application. Name, photos, phone and hours can follow before we approve you.</p>}
        {step >= 1 && step < 4 && <Button variant="quiet" onClick={() => void advance(true)} disabled={busy}>{d.id || step === 1 ? 'Apply now, finish later' : 'Finish later'}</Button>}
      </main>

      <aside className="biz-join-preview ui-wide-only">
        <span className="ui-eyebrow">How guests will see you</span>
        <div className="ui-card lift" style={{ overflow: 'hidden' }}>
          {d.photos[0] ? <img src={d.photos[0]} alt="" className="biz-cover" /> : <div className="biz-cover biz-preview-ph">Your photo</div>}
          <div style={{ padding: 16 }}>
            <div className="ui-between"><b className="ui-t3">{d.name || 'Your business'}</b><StatusTag tone="ok">New</StatusTag></div>
            <span className="ui-small">{[FITS.filter(f => d.fits.includes(f.key)).map(f => f.text).slice(0, 3).join(', '), d.neighborhood].filter(Boolean).join(' · ') || 'What you do · where you are'}</span>
            {d.open && <span className="ui-small" style={{ display: 'block' }}>Open {ampm(d.open)} – {ampm(d.close)}</span>}
          </div>
        </div>
        <div className="ui-card pad ui-hstack"><Icon name="sparkle" size={18} /><span className="ui-small">Places with 5+ photos get more taps on Market.</span></div>
      </aside>
    </div>
  )
}

function InReview({ id, name }: { id: string; name: string }) {
  const today = new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'America/Jamaica' })
  const [missing, setMissing] = useState<string[] | null>(null)
  useEffect(() => {
    apiJson<{ forApproval: string[] }>(`/api/biz/${id}/checklist`).then(r => setMissing(APPROVAL_ORDER.filter(k => r.forApproval.includes(k)))).catch(() => setMissing([]))
  }, [id])
  return (
    <div className="biz-join-done ui-stack">
      <span className="biz-done-ic biz-pop"><Icon name="check" size={34} /></span>
      <div><h1 className="ui-t1 biz-h1">You’re in review</h1><p className="ui-sub">{name} is with the ETA team. Here’s what happens next.</p></div>
      <ol className="biz-steps-v">
        <li data-state="done"><b>Sent today</b><span className="ui-small">{today}</span></li>
        <li><b>We call or visit</b><span className="ui-small">Within 7 days. We check the place matches your photos</span></li>
        <li><b>You go live</b><span className="ui-small">Guests can find you, book and pay</span></li>
      </ol>
      {missing === null ? <Skeleton h={120} r={16} /> : missing.length > 0 ? (
        <Card pad>
          <p className="ui-t3" style={{ margin: 0 }}>Still to do before we approve you</p>
          <List line>{missing.map(k => <ListRow key={k} lead={<span className="biz-num" />} title={MISSING_TEXT[k]?.owner ?? k} href={MISSING_TEXT[k]?.fix(id)} chevron />)}</List>
        </Card>
      ) : (
        <div className="ui-card pad"><p className="ui-t3" style={{ margin: 0 }}>While you wait</p><p className="ui-sub" style={{ margin: '4px 0 0' }}>Add more photos and set your menu. Your page is ready the moment you’re approved.</p></div>
      )}
      <Button size="xl" href={`/biz/${id}/listing`}>Set up my page</Button>
    </div>
  )
}
