'use client'

// The ETA team's side (Spec 7): one work queue, oldest first, with target
// times. Every action asks for a written reason and is logged; removing a
// business or a refund over US$500 waits for a second admin.
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { errorText } from '@/lib/errors'
import { apiJson, field } from '../biz-client'

type Queue = {
  secondAdmin: Array<{ id: string; action: string; targetId: string; reason: string; adminId: string; mine: boolean; createdAt: string; data: Record<string, unknown> }>
  applications: Array<{ id: string; name: string; category: string; city: string; appliedAt: string; missing: string[]; licenceUrl: string | null; licenceCheckedAt: string | null; broughtBy: string | null }>
  content: Array<{ id: string; name: string; pendingChanges: Record<string, unknown> }>
  fraud: { accounts: Array<{ id: string; name: string; email: string; pausedReason: string | null }>; businesses: Array<{ id: string; name: string; stateReason: string | null; fraudReview: boolean }>; alerts: Array<{ id: string; kind: string; userId: string }> }
  reports: Array<{ id: string; targetType: string; targetId: string; reason: string }>
  support: Array<{ id: string; kind: string; userId: string | null; note: string | null }>
  events: Array<{ id: string; title: string; promoterName: string | null; startAt: string; submittedAt: string | null }>
  earlyPayouts: Array<{ id: string; cents: number; createdAt: string; event: { title: string; startAt: string } }>
  money: {
    payouts: Array<{ id: string; batchDay: string; cents: number; vendor: { name: string; bankName: string | null; bankAccountLast4: string | null } }>
    cardRefunds: Array<{ id: string; userId: string; cents: number; status: string; error: string | null; createdAt: string }>
    topUpReviews: Array<{ id: string; userId: string; amountCents: number; feeCents: number; confirmedCents: number | null; createdAt: string }>
    problems: Array<{ id: string; transactionId: string; vendorId: string | null; note: string; createdAt: string }>
    reconciliation: Array<{ id: string; day: string; ourCents: number; wipayCents: number }>
  }
}
const usd = (c: number) => `US$${(c / 100).toFixed(2)}`

const age = (iso: string) => `${Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 86_400_000))} d`

export default function AdminQueue() {
  const [q, setQ] = useState<Queue | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [found, setFound] = useState<{ people: unknown[]; businesses: unknown[] } | null>(null)
  const load = () => apiJson<Queue>('/api/biz/admin/queue').then(setQ).catch(e => setMsg(errorText(e, 'en')))
  useEffect(() => { load() }, [])

  const run = async (action: string, targetId: string, data?: Record<string, unknown>) => {
    const reason = window.prompt(`Reason for ${action.replace(/_/g, ' ')} (logged with your name)`)
    if (!reason) return
    try {
      const r = await apiJson<{ status: string }>('/api/biz/admin/actions', { body: { action, targetId, reason, data } })
      setMsg(r.status === 'PENDING' ? 'Waiting for a second admin to approve.' : 'Done.')
      load()
    } catch (e) { setMsg(errorText(e, 'en')) }
  }
  const decide = async (id: string, approve: boolean) => {
    const reason = window.prompt(approve ? 'Why approve?' : 'Why reject?')
    if (!reason) return
    try { await apiJson(`/api/biz/admin/actions/${id}`, { body: { approve, reason } }); load() } catch (e) { setMsg(errorText(e, 'en')) }
  }
  const lookup = async () => { try { setFound(await apiJson(`/api/biz/admin/lookup?q=${encodeURIComponent(search)}`)) } catch (e) { setMsg(errorText(e, 'en')) } }

  const H = ({ children, target }: { children: React.ReactNode; target: string }) => <h2 style={{ fontSize: 17, fontWeight: 700, margin: '22px 0 8px' }}>{children} <span style={{ fontSize: 13, fontWeight: 500, color: 'var(--label-secondary)' }}>· target {target}</span></h2>
  const card = { padding: 12, marginBottom: 8 } as const

  return (
    <main>
      <Link href="/biz" style={{ color: 'var(--rum-text)', fontWeight: 600 }}>‹ ETA Business</Link>
      <h1 style={{ fontSize: 26, fontWeight: 800, margin: '8px 0 12px' }}>ETA team queue</h1>
      {msg && <p role="status" className="card" style={{ padding: 12 }}>{msg}</p>}

      <div style={{ display: 'flex', gap: 8 }}>
        <input style={field} placeholder="Look up a guest or business" value={search} onChange={e => setSearch(e.target.value)} />
        <button className="btn" onClick={lookup}>Find</button>
      </div>
      {found && <pre style={{ fontSize: 11, whiteSpace: 'pre-wrap', maxHeight: 320, overflow: 'auto', background: 'var(--system-bg-secondary)', padding: 10, borderRadius: 10, marginTop: 8 }}>{JSON.stringify(found, null, 2)}</pre>}

      {q && q.secondAdmin.length > 0 && <>
        <H target="same day">Needs a second admin</H>
        {q.secondAdmin.map(a => (
          <div key={a.id} className="card" style={card}>
            <strong>{a.action.replace(/_/g, ' ')}</strong> · {a.targetId}{a.data?.amountCents ? ` · US$${(Number(a.data.amountCents) / 100).toFixed(2)}` : ''}<br />
            <span style={{ fontSize: 13 }}>“{a.reason}”</span>
            {a.mine ? <p style={{ fontSize: 13, color: 'var(--label-secondary)' }}>Waiting for another admin.</p> : (
              <div style={{ display: 'flex', gap: 8, marginTop: 8 }}><button className="btn btn-primary" onClick={() => decide(a.id, true)}>Approve</button><button className="btn" onClick={() => decide(a.id, false)}>Reject</button></div>
            )}
          </div>
        ))}
      </>}

      <H target="7 days">Applications</H>
      {q?.applications.map(a => (
        <div key={a.id} className="card" style={card}>
          <strong>{a.name}</strong> · {a.category.toLowerCase()} · {a.city.replace(/_/g, ' ').toLowerCase()} · {age(a.appliedAt)}{a.broughtBy ? ` · via ${a.broughtBy}` : ''}<br />
          <span style={{ fontSize: 13, color: 'var(--label-secondary)' }}>{a.missing.length ? `Missing: ${a.missing.join(', ')}` : 'Ready to approve'}</span>
          <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
            <Link className="chip" href={`/vendor/${a.id}`}>View</Link>
            {a.licenceUrl && !a.licenceCheckedAt && <><a className="chip" href={a.licenceUrl} target="_blank" rel="noreferrer">Licence</a><button className="chip" onClick={() => run('check_licence', a.id)}>Licence OK</button></>}
            <button className="btn btn-primary" disabled={a.missing.length > 0} onClick={() => run('approve_business', a.id)}>Approve</button>
            <button className="btn" onClick={() => run('decline_business', a.id)}>Decline</button>
          </div>
        </div>
      ))}

      <H target="1 working day">Content</H>
      {q?.content.map(c => (
        <div key={c.id} className="card" style={card}>
          <strong>{c.name}</strong> wants to change {Object.keys(c.pendingChanges).join(', ')}: {JSON.stringify(c.pendingChanges)}
          <div style={{ display: 'flex', gap: 8, marginTop: 8 }}><button className="btn btn-primary" onClick={() => run('approve_change', c.id)}>Approve</button><button className="btn" onClick={() => run('reject_change', c.id)}>Reject</button></div>
        </div>
      ))}

      <H target="same day">Fraud</H>
      {q?.fraud.businesses.map(b => (
        <div key={b.id} className="card" style={card}>
          <strong>{b.name}</strong> · paused{b.fraudReview ? ' · fraud review' : ''} · {b.stateReason}
          <div style={{ display: 'flex', gap: 8, marginTop: 8 }}><button className="btn" onClick={() => run('unpause_business', b.id)}>Unpause</button><button className="btn" style={{ color: 'var(--error)' }} onClick={() => run('remove_business', b.id)}>Remove</button></div>
        </div>
      ))}
      {q?.fraud.accounts.map(u => (
        <div key={u.id} className="card" style={card}>
          <strong>{u.name}</strong> · {u.email} · {u.pausedReason ?? 'paused'}
          <div style={{ marginTop: 8 }}><button className="btn" onClick={() => run('unpause_account', u.id)}>Unpause</button></div>
        </div>
      ))}

      <H target="1 working day">Events to check</H>
      {q?.events.map(e => (
        <div key={e.id} className="card" style={card}>
          <strong>{e.title}</strong>{e.promoterName ? ` · ${e.promoterName}` : ''} · {new Date(e.startAt).toLocaleString('en-US', { timeZone: 'America/Jamaica', dateStyle: 'medium', timeStyle: 'short' })}
          <div style={{ display: 'flex', gap: 8, marginTop: 8 }}><button className="btn btn-primary" onClick={() => run('approve_event', e.id)}>Approve</button><button className="btn" onClick={() => run('reject_event', e.id)}>Send back</button></div>
        </div>
      ))}
      {q?.earlyPayouts.map(p => (
        <div key={p.id} className="card" style={card}>
          Early payout · <strong>{usd(p.cents)}</strong> · {p.event.title}
          <div style={{ display: 'flex', gap: 8, marginTop: 8 }}><button className="btn btn-primary" onClick={() => run('approve_early_payout', p.id)}>Approve</button><button className="btn" onClick={() => run('decline_early_payout', p.id)}>Decline</button></div>
        </div>
      ))}

      <H target="Monday">Money</H>
      <button className="btn" style={{ marginBottom: 8 }} onClick={() => run('build_payout_batch', 'batch')}>Build this week’s payout batch</button>
      {q?.money.payouts.map(p => (
        <div key={p.id} className="card" style={card}>
          Payout · <strong>{p.vendor.name}</strong> · {usd(p.cents)} · {p.vendor.bankName ?? 'bank'} ••{p.vendor.bankAccountLast4 ?? '—'} · batch {p.batchDay}
          <div style={{ marginTop: 8 }}><button className="btn btn-primary" onClick={() => { const reference = window.prompt('Bank transfer reference'); if (reference) run('mark_payout_paid', p.id, { reference }) }}>Mark paid</button></div>
        </div>
      ))}
      {q?.money.cardRefunds.map(r => (
        <div key={r.id} className="card" style={card}>
          Card refund {r.status === 'FAILED' ? 'failed to send' : 'needs a bank transfer'} · {usd(r.cents)} · {r.userId}{r.error ? ` · ${r.error}` : ''}
          <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
            {r.status === 'FAILED' && <button className="btn" onClick={() => run('retry_card_refund', r.id)}>Send again</button>}
            <button className="btn" onClick={() => { const reference = window.prompt('Reference of the refund sent by hand'); if (reference) run('retry_card_refund', r.id, { reference }) }}>Sent by hand</button>
          </div>
        </div>
      ))}
      {q?.money.topUpReviews.map(t => (
        <div key={t.id} className="card" style={card}>
          Top-up amount differs · asked {usd(t.amountCents + t.feeCents)}, WiPay confirmed {usd(t.confirmedCents ?? 0)} · {t.userId}
          <div style={{ display: 'flex', gap: 8, marginTop: 8 }}><button className="btn btn-primary" onClick={() => run('release_topup', t.id)}>Credit what WiPay confirmed</button><button className="btn" onClick={() => run('reject_topup', t.id)}>Refuse</button></div>
        </div>
      ))}
      {q?.money.problems.map(p => (
        <div key={p.id} className="card" style={card}>
          Problem not answered in 48 h · payment {p.transactionId}: “{p.note}”
          <div style={{ display: 'flex', gap: 8, marginTop: 8 }}><button className="btn" onClick={() => { const cents = window.prompt('Refund how much, in US cents? (blank for none)'); if (cents) run('refund_payment', p.transactionId, { amountCents: Number(cents) }) }}>Refund</button><button className="btn" onClick={() => run('resolve_problem', p.id)}>Resolve</button></div>
        </div>
      ))}
      {q?.money.reconciliation.map(r => <div key={r.id} className="card" style={card}>Reconciliation {r.day} doesn’t match · ETA {usd(r.ourCents)} · WiPay {usd(r.wipayCents)}</div>)}

      <H target="1 working day">Reports</H>
      {q?.reports.map(r => <div key={r.id} className="card" style={card}>{r.targetType.toLowerCase()} {r.targetId}: {r.reason}</div>)}

      <H target="same day">Support</H>
      {q?.support.map(s => <div key={s.id} className="card" style={card}>{s.kind} · {s.userId ?? 'guest'}{s.note ? ` · ${s.note}` : ''}</div>)}
    </main>
  )
}
