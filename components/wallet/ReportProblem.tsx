// components/wallet/ReportProblem.tsx — "Report a problem" on a receipt
// (Spec 1): customers can't refund themselves; this goes to the vendor first
// and to ETA if the vendor doesn't answer within 48 hours.
'use client'

import { useState } from 'react'
import { apiJson } from '@/lib/api-client'

export default function ReportProblem({ transactionId }: { transactionId: string }) {
  const [open, setOpen] = useState(false)
  const [note, setNote] = useState('')
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle')
  if (state === 'sent') return <p role="status" style={{ fontSize: '13px', color: 'var(--label-secondary)', marginTop: '16px' }}>Sent to the business. If they don’t answer within 48 hours, ETA steps in.</p>
  if (!open) return <button className="btn btn-tertiary" style={{ width: '100%', marginTop: '12px' }} onClick={() => setOpen(true)}>Report a problem</button>
  const send = async () => {
    if (note.trim().length < 3) return
    setState('sending')
    try {
      await apiJson(`/api/transactions/${transactionId}/problem`, { method: 'POST', body: { note: note.trim() } })
      setState('sent')
    } catch {
      setState('error')
    }
  }
  return (
    <div style={{ marginTop: '16px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
      <label htmlFor="problem-note" style={{ fontSize: '13px', fontWeight: 700, color: 'var(--label-secondary)' }}>What went wrong?</label>
      <textarea id="problem-note" value={note} onChange={e => setNote(e.target.value)} rows={3} maxLength={1000} style={{ width: '100%', padding: '12px', borderRadius: '12px', border: '1px solid var(--separator)', background: 'var(--system-bg-elevated)', fontSize: '15px', color: 'var(--label-primary)', fontFamily: 'inherit' }} />
      {state === 'error' && <p role="alert" style={{ fontSize: '13px', color: 'var(--error)' }}>That didn’t send. Try again.</p>}
      <button className="btn btn-primary" onClick={send} disabled={state === 'sending' || note.trim().length < 3}>{state === 'sending' ? 'Sending…' : 'Send to the business'}</button>
    </div>
  )
}
