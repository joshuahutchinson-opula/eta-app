'use client'

// Door mode (Spec 5, redesign "Door · Let in" and "Door · Don't let in").
// Always dark. Downloads the guest list before doors open and keeps it on
// the phone; every scan is checked against it with no signal, kept, and
// synced when the signal is back (another door phone's scan of the same
// ticket then shows Already used, and who let them in). Let in (green) or
// Don't let in (red). Lost phone: find the guest by name and check photo
// ID. No money here. On a wide screen it hands off to a phone.
import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import QrScanner from '@/components/QrScanner'
import Icon from '@/lib/icons'
import { Avatar, Button, HandoffCard, List, ListRow, SearchField, Sheet, StatusTag, useWide } from '@/components/ui'
import { offlineScan, type DoorList, type LocalScan } from '@/lib/door-offline'
import { apiJson, jmClock } from '../../../../biz-ui'

type Result = { ok: boolean; status: string; holder?: string; type?: string; table?: string | null; at?: string | null; by?: string | null; reason?: string; verified18?: boolean; photoUrl?: string | null; offline?: boolean }
const deviceKey = 'eta_door_device'
const SUB: Record<string, string> = { VALID: 'Valid', WELCOME_BACK: 'Welcome back', OUT: 'Scanned out', ALREADY_USED: 'Already used', WRONG_EVENT: 'Wrong event', NOT_VALID: 'Not valid' }
const timeText = (at: string | null | undefined) => (!at ? '' : at.length > 10 ? jmClock(at) : at)

export default function DoorMode({ params }: { params: { id: string; eventId: string } }) {
  const base = `/api/biz/${params.id}/events/${params.eventId}/door`
  const listKey = `eta_door_list_${params.eventId}`
  const queueKey = `eta_door_queue_${params.eventId}`
  const wide = useWide()
  const [anyway, setAnyway] = useState(false)
  const [title, setTitle] = useState<string>('')
  const [list, setList] = useState<DoorList | null>(null)
  const [counts, setCounts] = useState<{ checkedIn: number; tickets: number } | null>(null)
  const [result, setResult] = useState<Result | null>(null)
  const [manual, setManual] = useState('')
  const [finding, setFinding] = useState(false)
  const [q, setQ] = useState('')
  const [found, setFound] = useState<{ ticketId: string; holder: string; type: string; status: string; photoUrl: string | null }[]>([])
  const [online, setOnline] = useState(true)
  const [pending, setPending] = useState(0)
  const [direction, setDirection] = useState<'IN' | 'OUT'>('IN')
  const busy = useRef(false)
  const device = useRef('')

  const queue = (): LocalScan[] => { try { return JSON.parse(localStorage.getItem(queueKey) || '[]') } catch { return [] } }
  const saveQueue = (scans: LocalScan[]) => { localStorage.setItem(queueKey, JSON.stringify(scans)); setPending(scans.length) }

  const download = useCallback(async () => {
    const r = await apiJson<{ list: DoorList; counts: { checkedIn: number; tickets: number } }>(base)
    setList(r.list); setCounts(r.counts); setOnline(true)
    localStorage.setItem(listKey, JSON.stringify(r.list))
  }, [base, listKey])

  const sync = useCallback(async () => {
    const waiting = queue()
    if (!waiting.length) return
    const r = await apiJson<{ list: DoorList }>(`${base}/sync`, { body: { deviceId: device.current, scans: waiting.map(s => ({ code: s.code, direction: s.direction, scannedAt: s.scannedAt })) } })
    saveQueue([]); setList(r.list); localStorage.setItem(listKey, JSON.stringify(r.list)); setOnline(true)
  }, [base, listKey]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    device.current = localStorage.getItem(deviceKey) || `door-${Math.random().toString(36).slice(2, 10)}`
    localStorage.setItem(deviceKey, device.current)
    try { const cached = localStorage.getItem(listKey); if (cached) setList(JSON.parse(cached)) } catch { /* none */ }
    setPending(queue().length)
    download().catch(() => setOnline(false))
    apiJson<{ events: Array<{ id: string; title: string }> }>(`/api/biz/${params.id}/events`).then(r => setTitle(r.events.find(e => e.id === params.eventId)?.title ?? '')).catch(() => {})
    const i = setInterval(() => { sync().then(download).catch(() => setOnline(false)) }, 20_000)
    return () => clearInterval(i)
  }, [download, sync, listKey, params.id, params.eventId]) // eslint-disable-line react-hooks/exhaustive-deps

  const show = (r: Result) => {
    setResult(r)
    try { navigator.vibrate?.(r.ok ? 60 : [120, 60, 120]) } catch { /* no vibration */ }
  }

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
        if (!list) return show({ ok: false, status: 'NOT_VALID', reason: 'No guest list on this phone yet. Find them by name when the signal’s back.' })
        const waiting = queue()
        const r = await offlineScan(list, raw, waiting, Date.now(), direction)
        saveQueue([...waiting, { code: raw, ticketId: 'row' in r ? r.row.ticketId : null, direction, scannedAt: new Date().toISOString(), result: r.status }])
        show('row' in r ? { ok: r.ok, status: r.status, holder: r.row.holder, type: r.row.type, table: r.row.table, verified18: r.row.verified18, photoUrl: r.row.photoUrl, at: 'at' in r ? r.at : null, offline: true } : { ok: false, status: r.status, reason: r.reason, offline: true })
      }
    } finally { busy.current = false }
  }

  const search = async () => {
    try { setFound((await apiJson<{ guests: typeof found }>(`${base}/search?q=${encodeURIComponent(q)}`)).guests) }
    catch { setFound((list?.rows ?? []).filter(r => r.holder.toLowerCase().includes(q.toLowerCase())).map(r => ({ ticketId: r.ticketId, holder: r.holder, type: r.type, status: r.status === 'VALID' ? 'Valid' : 'Checked in', photoUrl: r.photoUrl }))) }
  }
  const letIn = async (ticketId: string) => {
    setFinding(false)
    try { show(await apiJson<Result>(base, { body: { ticketId, deviceId: device.current, direction } })) }
    catch { const waiting = queue(); saveQueue([...waiting, { code: `id:${ticketId}`, ticketId, direction, scannedAt: new Date().toISOString(), result: 'VALID' }]); show({ ok: true, status: 'VALID', reason: 'Saved on this phone; it syncs when the signal is back', offline: true }) }
  }

  const inCount = counts?.checkedIn ?? list?.rows.filter(r => r.status !== 'VALID').length ?? 0
  const total = counts?.tickets ?? list?.rows.length ?? 0
  const leave = `/biz/${params.id}/events/${params.eventId}`

  if (wide && !anyway) {
    return (
      <div className="ui biz-full" data-theme="dark" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24, background: '#000' }}>
        <div className="ui-stack" style={{ maxWidth: 640, width: '100%' }}>
          <Link href={leave} className="ui-iconbtn" aria-label="Leave Door mode"><Icon name="close" size={19} /></Link>
          <HandoffCard job="door" title="Door mode works on a phone" text="Open it on the phone at the door: it scans tickets with the camera and keeps working with no signal." />
          <Button variant="quiet" onClick={() => setAnyway(true)}>Use this screen anyway: type codes and find guests by name</Button>
        </div>
      </div>
    )
  }

  return (
    <div className="ui biz-full biz-door" data-theme="dark">
      <div className="biz-door-top">
        <Link href={leave} className="ui-iconbtn" aria-label="Leave Door mode"><Icon name="close" size={19} /></Link>
        <div className="ui-grow" style={{ minWidth: 0 }}>
          <b className="ui-trunc" style={{ display: 'block' }}>{title || 'Door mode'}</b>
          <span className="ui-small">{online ? 'Door mode · works offline' : 'No signal · checking the list on this phone'}{pending ? ` · ${pending} to sync` : ''}</span>
        </div>
        <div className="biz-door-count ui-num" aria-label={`${inCount} of ${total} in`}>{inCount}<span>/{total}</span></div>
      </div>

      {list?.reentry && (
        <div className="ui-seg" role="group" aria-label="Scanning" style={{ margin: '0 16px' }}>
          {(['IN', 'OUT'] as const).map(d => <button key={d} type="button" aria-pressed={direction === d} onClick={() => setDirection(d)}>{d === 'IN' ? 'Scanning in' : 'Scanning out'}</button>)}
        </div>
      )}

      {!result ? (
        <div className="biz-door-scan">
          <div className="biz-door-frame"><QrScanner onCode={scan} active={!result && !finding} /></div>
          <p className="ui-sub" style={{ textAlign: 'center' }}>Point at the guest’s ticket</p>
          <form onSubmit={e => { e.preventDefault(); if (manual.trim()) void scan(manual.trim()); setManual('') }} className="ui-hstack" style={{ padding: '0 16px' }}>
            <input className="ui-input ui-grow" placeholder="Or type a ticket code" value={manual} onChange={e => setManual(e.target.value.toUpperCase())} aria-label="Ticket code" />
            <Button type="submit" variant="quiet" size="md">Check</Button>
          </form>
        </div>
      ) : (
        <div className={`biz-door-result ${result.ok ? 'ok' : 'bad'}`} role="alert">
          <div className="biz-door-verdict">
            <span className="biz-door-mark"><Icon name={result.ok ? 'check' : 'close'} size={34} /></span>
            <span><b>{result.ok ? (result.status === 'OUT' ? 'Scanned out' : 'Let in') : 'Don’t let in'}</b><span>{SUB[result.status] ?? result.status}{result.ok && result.status === 'VALID' ? ` · checked in ${jmClock(new Date().toISOString())}` : ''}{result.offline ? ' · saved offline' : ''}</span></span>
          </div>
          {result.holder && (
            <div className="biz-door-guest">
              <Avatar name={result.holder} src={result.photoUrl} size={72} />
              <span className="ui-grow"><b>{result.holder}</b><span>{[result.type, result.table].filter(Boolean).join(' · ')}</span></span>
              {result.verified18 && <StatusTag tone="ok">Verified 18+</StatusTag>}
            </div>
          )}
          {result.status === 'ALREADY_USED' && (
            <p className="biz-door-why">This ticket was scanned at <b>{timeText(result.at) || 'an earlier time'}</b>{result.by ? <> by <b>{result.by}</b></> : ''}. Ask for ID and use Find by name if it’s a mistake.</p>
          )}
          {result.reason && <p className="biz-door-why">{result.reason}</p>}
        </div>
      )}

      <div className="biz-door-actions">
        <Button variant={result ? 'main' : 'quiet'} size="xl" className="ui-grow" onClick={() => setResult(null)} disabled={!result}>Scan next</Button>
        <Button variant="quiet" size="xl" className="ui-grow" onClick={() => { setFinding(true); setFound([]); setQ('') }}>Find by name</Button>
      </div>

      <Sheet open={finding} onClose={() => setFinding(false)} title="Find by name" sub="Lost phone or a flat battery: check their photo ID first.">
        <form onSubmit={e => { e.preventDefault(); void search() }} className="ui-stack">
          <SearchField label="Guest name" placeholder="Guest name" kbd={null} autoFocus value={q} onChange={setQ} />
          <Button type="submit" variant="quiet" disabled={!q.trim()}>Find</Button>
        </form>
        {found.length > 0 && (
          <List style={{ marginTop: 12 }}>
            {found.map(g => <ListRow key={g.ticketId} lead={<Avatar name={g.holder} src={g.photoUrl} size={40} />} title={g.holder} sub={`${g.type} · ${g.status}`}
              trail={g.status === 'Valid' ? <Button size="sm" onClick={() => void letIn(g.ticketId)}>Let in</Button> : <StatusTag tone="due">In</StatusTag>} />)}
          </List>
        )}
      </Sheet>
    </div>
  )
}
