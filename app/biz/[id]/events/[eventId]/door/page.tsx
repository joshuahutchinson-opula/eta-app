'use client'

// Door mode (Spec 5). Downloads the guest list before doors open and keeps
// it on the phone; every scan is checked against it with no signal, kept,
// and synced when the signal is back (another door phone's scan of the
// same ticket then shows Already used). Full-screen green or red result.
// Lost phone: find the guest by name and check photo ID. No money here.
import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import QrScanner from '@/components/QrScanner'
import { apiJson } from '../../../../biz-client'
import { offlineScan, type DoorList, type LocalScan } from '@/lib/door-offline'

type Result = { ok: boolean; status: string; holder?: string; type?: string; table?: string | null; at?: string | null; reason?: string; verified18?: boolean; photoUrl?: string | null }
const deviceKey = 'eta_door_device'
const LABEL: Record<string, string> = { VALID: 'Valid', WELCOME_BACK: 'Welcome back', OUT: 'Scanned out', ALREADY_USED: 'Already used', WRONG_EVENT: 'Wrong event', NOT_VALID: 'Not valid' }

export default function DoorMode({ params }: { params: { id: string; eventId: string } }) {
  const base = `/api/biz/${params.id}/events/${params.eventId}/door`
  const listKey = `eta_door_list_${params.eventId}`
  const queueKey = `eta_door_queue_${params.eventId}`
  const [list, setList] = useState<DoorList | null>(null)
  const [counts, setCounts] = useState<{ checkedIn: number; tickets: number } | null>(null)
  const [result, setResult] = useState<Result | null>(null)
  const [manual, setManual] = useState('')
  const [q, setQ] = useState('')
  const [found, setFound] = useState<{ ticketId: string; holder: string; type: string; status: string; photoUrl: string | null }[]>([])
  const [online, setOnline] = useState(true)
  const [direction, setDirection] = useState<'IN' | 'OUT'>('IN')
  const busy = useRef(false)
  const device = useRef('')

  const queue = (): LocalScan[] => { try { return JSON.parse(localStorage.getItem(queueKey) || '[]') } catch { return [] } }
  const saveQueue = (scans: LocalScan[]) => localStorage.setItem(queueKey, JSON.stringify(scans))

  const download = useCallback(async () => {
    const r = await apiJson<{ list: DoorList; counts: { checkedIn: number; tickets: number } }>(base)
    setList(r.list); setCounts(r.counts); setOnline(true)
    localStorage.setItem(listKey, JSON.stringify(r.list))
  }, [base, listKey])

  const sync = useCallback(async () => {
    const pending = queue()
    if (!pending.length) return
    const r = await apiJson<{ list: DoorList }>(`${base}/sync`, { body: { deviceId: device.current, scans: pending.map(s => ({ code: s.code, direction: s.direction, scannedAt: s.scannedAt })) } })
    saveQueue([]); setList(r.list); localStorage.setItem(listKey, JSON.stringify(r.list)); setOnline(true)
  }, [base, listKey]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    device.current = localStorage.getItem(deviceKey) || `door-${Math.random().toString(36).slice(2, 10)}`
    localStorage.setItem(deviceKey, device.current)
    try { const cached = localStorage.getItem(listKey); if (cached) setList(JSON.parse(cached)) } catch {}
    download().catch(() => setOnline(false))
    const i = setInterval(() => { sync().then(download).catch(() => setOnline(false)) }, 20_000)
    return () => clearInterval(i)
  }, [download, sync, listKey])

  const show = (r: Result) => { setResult(r); setTimeout(() => setResult(null), 2500) }

  const scan = async (raw: string) => {
    if (busy.current || result) return
    busy.current = true
    try {
      try {
        await sync()
        const r = await apiJson<Result>(base, { body: { code: raw, deviceId: device.current, direction } })
        show(r); setOnline(true)
        download().catch(() => {})
      } catch {
        // No signal: check against the downloaded list and keep the scan.
        setOnline(false)
        if (!list) return show({ ok: false, status: 'NOT_VALID', reason: 'No guest list on this phone yet' })
        const pending = queue()
        const r = await offlineScan(list, raw, pending, Date.now(), direction)
        saveQueue([...pending, { code: raw, ticketId: 'row' in r ? r.row.ticketId : null, direction, scannedAt: new Date().toISOString(), result: r.status }])
        show('row' in r ? { ok: r.ok, status: r.status, holder: r.row.holder, type: r.row.type, table: r.row.table, verified18: r.row.verified18, photoUrl: r.row.photoUrl, at: 'at' in r ? r.at : null } : { ok: false, status: r.status, reason: r.reason })
      }
    } finally { busy.current = false }
  }

  const search = async () => {
    try { setFound((await apiJson<{ guests: typeof found }>(`${base}/search?q=${encodeURIComponent(q)}`)).guests) }
    catch { setFound((list?.rows ?? []).filter(r => r.holder.toLowerCase().includes(q.toLowerCase())).map(r => ({ ticketId: r.ticketId, holder: r.holder, type: r.type, status: r.status === 'VALID' ? 'Valid' : 'Checked in', photoUrl: r.photoUrl }))) }
  }
  const letIn = async (ticketId: string) => {
    try { show(await apiJson<Result>(base, { body: { ticketId, deviceId: device.current, direction } })) }
    catch { const pending = queue(); saveQueue([...pending, { code: `id:${ticketId}`, ticketId, direction, scannedAt: new Date().toISOString(), result: 'VALID' }]); show({ ok: true, status: 'VALID', reason: 'Saved; it syncs when the signal is back' }) }
  }

  if (result) {
    return (
      <div role="alert" onClick={() => setResult(null)} style={{ position: 'fixed', inset: 0, zIndex: 70, background: result.ok ? '#0B6E2E' : '#B3261E', color: '#fff', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: 24, textAlign: 'center' }}>
        {result.photoUrl && <img src={result.photoUrl} alt="" width={120} height={120} style={{ borderRadius: 60, objectFit: 'cover', marginBottom: 12 }} />}
        <p style={{ fontSize: 40, fontWeight: 800 }}>{LABEL[result.status] ?? result.status}{result.status === 'ALREADY_USED' && result.at ? ` ${result.at.length > 10 ? new Date(result.at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Jamaica' }) : result.at}` : ''}</p>
        {result.ok && <p style={{ fontSize: 24, marginTop: 8 }}>{result.type} · {result.holder}</p>}
        {result.verified18 && <p style={{ fontSize: 20, marginTop: 6, fontWeight: 700 }}>Verified 18+</p>}
        {result.table && <p style={{ fontSize: 18, marginTop: 6 }}>Table: {result.table}</p>}
        {!result.ok && result.holder && <p style={{ fontSize: 20, marginTop: 8 }}>{result.holder}</p>}
        {result.reason && <p style={{ fontSize: 18, marginTop: 8 }}>{result.reason}</p>}
      </div>
    )
  }

  return (
    <main>
      <Link href={`/biz/${params.id}`} style={{ color: 'var(--rum-text)', fontWeight: 600 }}>‹ Today</Link>
      <h1 style={{ fontSize: 26, fontWeight: 800, margin: '8px 0 4px' }}>Door mode</h1>
      <p style={{ fontSize: 14, color: 'var(--label-secondary)', marginBottom: 12 }}>
        {online ? 'Online' : 'No signal: checking against the list on this phone'}{list ? ` · ${list.rows.length} on the list` : ''}{counts ? ` · ${counts.checkedIn} of ${counts.tickets} in` : ''}{queue().length ? ` · ${queue().length} to sync` : ''}
      </p>
      {list?.reentry && (
        <div style={{ display: 'flex', gap: 6, marginBottom: 12 }}>
          {(['IN', 'OUT'] as const).map(d => <button key={d} className={`chip ${direction === d ? 'active' : ''}`} onClick={() => setDirection(d)}>{d === 'IN' ? 'Scanning in' : 'Scanning out'}</button>)}
        </div>
      )}
      <QrScanner onCode={scan} active={!result} />
      <form onSubmit={e => { e.preventDefault(); if (manual.trim()) scan(manual.trim()); setManual('') }} style={{ display: 'flex', gap: 8, marginTop: 12 }}>
        <input className="card" style={{ flex: 1, padding: 12, fontSize: 16 }} placeholder="Type a ticket code" value={manual} onChange={e => setManual(e.target.value.toUpperCase())} aria-label="Ticket code" />
        <button className="btn btn-primary" type="submit">Check</button>
      </form>
      <h2 style={{ fontSize: 17, fontWeight: 700, margin: '20px 0 8px' }}>Lost phone? Find them by name</h2>
      <form onSubmit={e => { e.preventDefault(); search() }} style={{ display: 'flex', gap: 8 }}>
        <input className="card" style={{ flex: 1, padding: 12, fontSize: 16 }} placeholder="Name" value={q} onChange={e => setQ(e.target.value)} aria-label="Guest name" />
        <button className="btn" type="submit">Find</button>
      </form>
      {found.map(g => (
        <div key={g.ticketId} className="card" style={{ padding: 12, marginTop: 6, display: 'flex', alignItems: 'center', gap: 10 }}>
          {g.photoUrl && <img src={g.photoUrl} alt="" width={40} height={40} style={{ borderRadius: 20, objectFit: 'cover' }} />}
          <span style={{ flex: 1 }}><strong>{g.holder}</strong> · {g.type}<br /><span style={{ fontSize: 13, color: 'var(--label-secondary)' }}>{g.status} · check their photo ID</span></span>
          {g.status === 'Valid' && <button className="btn btn-primary" onClick={() => letIn(g.ticketId)}>Let in</button>}
        </div>
      ))}
    </main>
  )
}
