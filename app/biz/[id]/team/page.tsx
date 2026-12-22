'use client'

// Owners only: the team (add with an ETA email, set roles and a manager's
// refund limit, remove at once), getting paid (bank details and TRN, after
// Face ID or passcode plus an email code), the agreement, the licence, and
// closing the business.
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { uploadPhoto } from '@/lib/api-client'
import { errorText } from '@/lib/errors'
import { apiWith, confirmItsYou } from '@/lib/step-up-client'
import { apiJson, field, label, type Business } from '../../biz-client'

interface Member { userId: string; name: string; email: string; role: string; refundLimitCents: number | null; canSeeMoney: boolean }

export default function Team({ params }: { params: { id: string } }) {
  const router = useRouter()
  const [b, setB] = useState<Business | null>(null)
  const [staff, setStaff] = useState<Member[]>([])
  const [agreed, setAgreed] = useState<boolean | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [add, setAdd] = useState({ email: '', role: 'STAFF', limit: '' })
  const [bank, setBank] = useState({ accountName: '', bankName: '', branch: '', accountNumber: '', trn: '', registrationNo: '' })
  const [typed, setTyped] = useState('')

  const load = async () => {
    const [x, s, a] = await Promise.all([
      apiJson<{ business: Business }>(`/api/biz/${params.id}`),
      apiJson<{ staff: Member[] }>(`/api/biz/${params.id}/staff`),
      apiJson<{ accepted: boolean }>(`/api/vendor-agreement/accept?vendorId=${params.id}`),
    ])
    setB(x.business); setStaff(s.staff); setAgreed(a.accepted)
  }
  useEffect(() => { load().catch(e => setMsg(errorText(e, 'en'))) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const act = (fn: () => Promise<unknown>) => async () => { setMsg(null); try { await fn(); await load() } catch (e) { setMsg(errorText(e, 'en')) } }

  const addMember = act(async () => {
    await apiJson(`/api/biz/${params.id}/staff`, { body: { email: add.email, role: add.role, ...(add.role === 'MANAGER' ? { refundLimitCents: Math.round(Number(add.limit || 0) * 100) } : {}) } })
    setAdd({ email: '', role: 'STAFF', limit: '' })
  })
  const remove = (m: Member) => act(async () => { if (window.confirm(`Remove ${m.name}? Their access stops now.`)) await apiJson(`/api/biz/${params.id}/staff`, { method: 'DELETE', body: { userId: m.userId } }) })
  const saveBank = act(async () => {
    const headers = await confirmItsYou('bank_details')
    if (!headers) return
    await apiJson('/api/auth/step-up/options', { body: { purpose: 'bank_details', preferEmail: true } })
    const emailCode = window.prompt('We emailed you a 6-digit code. Enter it to save your bank details.')
    if (!emailCode) return
    const r = await apiWith<{ payoutHoldUntil: string | null }>(`/api/biz/${params.id}/bank`, headers, { method: 'PUT', body: { ...bank, emailCode: emailCode.trim(), branch: bank.branch || undefined, registrationNo: bank.registrationNo || undefined } })
    setMsg(r.payoutHoldUntil ? `Saved. Your next payout waits until ${new Date(r.payoutHoldUntil).toLocaleDateString()} to keep it safe.` : 'Saved.')
  })
  const accept = act(async () => { await apiJson('/api/vendor-agreement/accept', { body: { vendorId: params.id, typedName: typed } }) })
  const licence = act(async () => {
    const input = document.createElement('input'); input.type = 'file'; input.accept = 'image/*,application/pdf'
    const file = await new Promise<File | null>(res => { input.onchange = () => res(input.files?.[0] ?? null); input.click() })
    if (file) await apiJson(`/api/biz/${params.id}/licence`, { method: 'PUT', body: { url: await uploadPhoto(file, 'licences') } })
  })
  const close = (mode: 'pause' | 'reopen' | 'remove') => act(async () => {
    const q = { pause: 'Close for a while? You’ll be hidden and take no new bookings; existing ones stay.', reopen: 'Reopen your business?', remove: 'Leave ETA for good? Future bookings and tickets are refunded in full. This can’t be undone.' }[mode]
    if (!window.confirm(q)) return
    await apiJson(`/api/biz/${params.id}/close`, { body: { mode } })
    if (mode === 'remove') router.replace('/biz')
  })

  if (!b) return <main>{msg ?? 'Loading…'}</main>
  return (
    <main>
      <Link href={`/biz/${params.id}`} style={{ color: 'var(--rum-text)', fontWeight: 600 }}>‹ Today</Link>
      <h1 style={{ fontSize: 26, fontWeight: 800, margin: '8px 0 12px' }}>Team and getting paid</h1>
      {msg && <p role="status" className="card" style={{ padding: 12, marginBottom: 12 }}>{msg}</p>}

      <h2 style={{ fontSize: 17, fontWeight: 700 }}>Team</h2>
      {staff.map(m => (
        <div key={m.userId} className="card" style={{ padding: 12, margin: '6px 0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span><strong>{m.name}</strong> · {m.role.toLowerCase()}{m.role === 'MANAGER' ? ` · refunds up to US$${((m.refundLimitCents ?? 0) / 100).toFixed(0)}${m.canSeeMoney ? ' · sees money' : ''}` : ''}<br /><span style={{ fontSize: 13, color: 'var(--label-secondary)' }}>{m.email}</span></span>
          <button className="chip" onClick={remove(m)}>Remove</button>
        </div>
      ))}
      <div className="card" style={{ padding: 12, marginTop: 8 }}>
        <input style={field} type="email" placeholder="Their ETA email" value={add.email} onChange={e => setAdd({ ...add, email: e.target.value })} />
        <div style={{ display: 'flex', gap: 6, margin: '8px 0' }}>{['OWNER', 'MANAGER', 'STAFF', 'DOOR'].map(r => <button key={r} className={`chip ${add.role === r ? 'active' : ''}`} onClick={() => setAdd({ ...add, role: r })}>{r.toLowerCase()}</button>)}</div>
        {add.role === 'MANAGER' && <input style={field} inputMode="decimal" placeholder="Refund limit (US$)" value={add.limit} onChange={e => setAdd({ ...add, limit: e.target.value })} />}
        <button className="btn btn-primary" style={{ marginTop: 8 }} disabled={!add.email} onClick={addMember}>Add to team</button>
      </div>

      <h2 style={{ fontSize: 17, fontWeight: 700, marginTop: 24 }}>Getting paid</h2>
      {b.bank && <p style={{ fontSize: 14, margin: '6px 0' }}>{b.bank.bank} · {b.bank.name} · account ending {b.bank.last4}</p>}
      <label style={label}>Account name (business or owner)</label><input style={field} value={bank.accountName} onChange={e => setBank({ ...bank, accountName: e.target.value })} />
      <label style={label}>Bank</label><input style={field} value={bank.bankName} onChange={e => setBank({ ...bank, bankName: e.target.value })} />
      <label style={label}>Branch</label><input style={field} value={bank.branch} onChange={e => setBank({ ...bank, branch: e.target.value })} />
      <label style={label}>Account number</label><input style={field} inputMode="numeric" value={bank.accountNumber} onChange={e => setBank({ ...bank, accountNumber: e.target.value })} />
      <label style={label}>TRN</label><input style={field} inputMode="numeric" value={bank.trn} onChange={e => setBank({ ...bank, trn: e.target.value })} />
      <label style={label}>Business registration number (if you have one)</label><input style={field} value={bank.registrationNo} onChange={e => setBank({ ...bank, registrationNo: e.target.value })} />
      <button className="btn btn-primary" style={{ marginTop: 12 }} disabled={!bank.accountName || !bank.bankName || !bank.accountNumber || !bank.trn} onClick={saveBank}>{b.bank ? 'Change bank details' : 'Save bank details'}</button>

      <h2 style={{ fontSize: 17, fontWeight: 700, marginTop: 24 }}>Vendor agreement</h2>
      {agreed ? <p style={{ fontSize: 14 }}>Accepted.</p> : (
        <>
          <p style={{ fontSize: 14, color: 'var(--label-secondary)', margin: '6px 0' }}>ETA keeps 5% of each payment (0% for transport). Money is paid out every Monday after 7 days. You can refund for 30 days. <Link href="/vendor-agreement">Read it all</Link></p>
          <input style={field} placeholder="Type your full name to accept" value={typed} onChange={e => setTyped(e.target.value)} />
          <button className="btn btn-primary" style={{ marginTop: 8 }} disabled={typed.trim().length < 2} onClick={accept}>I accept</button>
        </>
      )}

      {(b.category === 'TRANSPORT' || b.labels.includes('tour')) && (
        <>
          <h2 style={{ fontSize: 17, fontWeight: 700, marginTop: 24 }}>Licence</h2>
          <p style={{ fontSize: 14, color: 'var(--label-secondary)', margin: '6px 0' }}>Drivers and tour operators: your JUTA or TPDCo licence, checked by ETA before approval.</p>
          <button className="btn" onClick={licence}>Upload licence</button>
        </>
      )}

      <h2 style={{ fontSize: 17, fontWeight: 700, marginTop: 24 }}>Closing</h2>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
        {b.state === 'LIVE' && <button className="btn" onClick={close('pause')}>Closed for a while</button>}
        {b.state === 'PAUSED' && <button className="btn" onClick={close('reopen')}>Reopen</button>}
        <button className="btn" style={{ color: 'var(--error)' }} onClick={close('remove')}>Leave ETA</button>
      </div>
    </main>
  )
}
