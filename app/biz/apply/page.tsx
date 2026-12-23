'use client'

// Joining ETA, step 1: apply (about 10 minutes from a phone). The owner's ID,
// bank details and the agreement follow on the business's Team screen.
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { uploadPhoto } from '@/lib/api-client'
import { errorText } from '@/lib/errors'
import { apiJson, field, label } from '../biz-client'

const TOWNS = ['NEGRIL', 'MONTEGO_BAY', 'OCHO_RIOS', 'KINGSTON', 'PORT_ANTONIO', 'TREASURE_BEACH', 'RUNAWAY_BAY', 'FALMOUTH', 'SAVANNA_LA_MAR', 'LUCEA', 'BLACK_RIVER', 'MANDEVILLE', 'ST_ANNS_BAY', 'DISCOVERY_BAY', 'PORT_MARIA', 'ORACABESSA', 'MAY_PEN', 'SPANISH_TOWN', 'PORT_ROYAL', 'MORANT_BAY']
const CATS: Array<[string, string]> = [['FOOD', 'Food'], ['DRINKS', 'Drinks / bar'], ['ACTIVITY', 'Activity or tour'], ['TRANSPORT', 'Driver / transport'], ['WELLNESS', 'Wellness'], ['BEACH', 'Beach'], ['ACCOMMODATION', 'Hotel / villa'], ['OTHER', 'Other']]
const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const

export default function Apply() {
  const router = useRouter()
  const [f, setF] = useState({ name: '', category: 'FOOD', city: 'NEGRIL', neighborhood: '', phone: '', open: '09:00', close: '21:00', broughtBy: '' })
  const [types, setTypes] = useState<string[]>(['VENDOR'])
  const [days, setDays] = useState<string[]>([...DAYS])
  const [pin, setPin] = useState<{ lat: number; lng: number } | null>(null)
  const [photo, setPhoto] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })

  const locate = () => navigator.geolocation.getCurrentPosition(p => setPin({ lat: p.coords.latitude, lng: p.coords.longitude }), () => setMsg('Allow location, standing at your business, to drop the pin.'), { enableHighAccuracy: true })
  const submit = async () => {
    setMsg(null)
    if (!pin) return setMsg('Drop the map pin at your business first.')
    if (!photo) return setMsg('Add one photo.')
    setBusy(true)
    try {
      const hours = Object.fromEntries(days.map(d => [d, [[f.open, f.close]]]))
      const r = await apiJson<{ business: { id: string } }>('/api/biz/apply', { body: { name: f.name, types, category: f.category, city: f.city, neighborhood: f.neighborhood, lat: pin.lat, lng: pin.lng, phone: f.phone, hours, photo, ...(f.broughtBy ? { broughtBy: f.broughtBy } : {}) } })
      router.replace(`/biz/${r.business.id}/team?welcome=1`)
    } catch (e) { setMsg(errorText(e, 'en')) } finally { setBusy(false) }
  }

  return (
    <main>
      <h1 style={{ fontSize: 26, fontWeight: 800 }}>Put your business on ETA</h1>
      <p style={{ color: 'var(--label-secondary)', margin: '4px 0 8px' }}>ETA checks every business by call or visit and answers within 7 days.</p>
      <label style={label}>Business name</label><input style={field} value={f.name} onChange={set('name')} />
      <label style={label}>What you do</label>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {[['VENDOR', 'Food, drink, shop, tour or ride'], ['PROMOTER', 'Parties and events'], ['PARTNER', 'Hotel, villa or guesthouse']].map(([k, l]) => (
          <button key={k} className={`chip ${types.includes(k) ? 'active' : ''}`} aria-pressed={types.includes(k)} onClick={() => setTypes(t => t.includes(k) ? t.filter(x => x !== k) : [...t, k])}>{l}</button>
        ))}
      </div>
      <label style={label}>Type</label>
      <select style={field} value={f.category} onChange={set('category')}>{CATS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
      <label style={label}>Town</label>
      <select style={field} value={f.city} onChange={set('city')}>{TOWNS.map(t => <option key={t} value={t}>{t.replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, c => c.toUpperCase())}</option>)}</select>
      <label style={label}>Area (e.g. West End)</label><input style={field} value={f.neighborhood} onChange={set('neighborhood')} />
      <label style={label}>Map pin</label>
      <button className="btn" onClick={locate}>{pin ? `Pinned · ${pin.lat.toFixed(4)}, ${pin.lng.toFixed(4)}` : 'I’m at my business now'}</button>
      <label style={label}>Phone</label><input style={field} inputMode="tel" value={f.phone} onChange={set('phone')} />
      <label style={label}>Opening hours</label>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
        {DAYS.map(d => <button key={d} className={`chip ${days.includes(d) ? 'active' : ''}`} onClick={() => setDays(x => x.includes(d) ? x.filter(y => y !== d) : [...x, d])}>{d}</button>)}
      </div>
      <div style={{ display: 'flex', gap: 8 }}><input type="time" style={field} value={f.open} onChange={set('open')} /><input type="time" style={field} value={f.close} onChange={set('close')} /></div>
      <label style={label}>One photo</label>
      <input type="file" accept="image/*" onChange={async e => { const file = e.target.files?.[0]; if (file) { try { setPhoto(await uploadPhoto(file, 'vendors')) } catch (err) { setMsg(errorText(err, 'en')) } } }} />
      {photo && <img src={photo} alt="" style={{ width: '100%', borderRadius: 12, marginTop: 8 }} />}
      <label style={label}>Who brought you in? (partner hotel code, optional)</label><input style={field} value={f.broughtBy} onChange={set('broughtBy')} />
      {msg && <p role="alert" style={{ color: 'var(--error)', marginTop: 12 }}>{msg}</p>}
      <button className="btn btn-primary" style={{ width: '100%', marginTop: 20 }} disabled={busy || !f.name || !f.neighborhood || !f.phone || !types.length} onClick={submit}>{busy ? 'Sending…' : 'Apply'}</button>
    </main>
  )
}
