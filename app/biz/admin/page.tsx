'use client'

// The ETA team's side (Spec 7, redesign "Web · ETA admin queue"): one work
// queue, oldest first, with target times. Businesses waiting on the left,
// the one picked in a side panel with its checklist. Every action asks for
// a written reason (logged with your name); removing a business or a refund
// over US$500 waits for a second admin. Admin amounts stay in US$: they are
// the ledger's own figures.
import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { getCurrentUser } from '@/lib/auth-client'
import { errorText } from '@/lib/errors'
import Icon from '@/lib/icons'
import { Avatar, Button, Card, CardHeader, Chip, Chips, EmptyState, ErrorBox, Field, List, ListRow, SearchField, Segmented, Sheet, SkeletonList, StatTile, StatusTag, TextArea, useMe, type Tone } from '@/components/ui'
import { apiJson } from '../biz-client'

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
type Section = 'businesses' | 'events' | 'money' | 'reports' | 'lookup'
interface Ask { action: string; targetId: string; title: string; data?: Record<string, unknown>; extra?: 'reference' | 'cents'; decide?: { id: string; approve: boolean } }

const usd = (c: number) => `US$${(c / 100).toFixed(2)}`
const days = (iso: string) => Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 86_400_000))
const town = (c: string) => c.replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, x => x.toUpperCase())
const MISSING: Record<string, string> = { owner_id: 'Owner verifies their ID', bank_details: 'Bank account and TRN', agreement: 'Vendor agreement', licence: 'Licence checked by ETA' }
const CHECKS = ['owner_id', 'bank_details', 'agreement', 'licence'] as const

export default function AdminQueue() {
  const router = useRouter()
  const { me } = useMe()
  const [q, setQ] = useState<Queue | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [section, setSection] = useState<Section>('businesses')
  const [filter, setFilter] = useState<'all' | 'ready' | 'waiting' | 'late'>('all')
  const [picked, setPicked] = useState<string | null>(null)
  const [ask, setAsk] = useState<Ask | null>(null)
  const [search, setSearch] = useState('')
  const [found, setFound] = useState<{ people: Array<Record<string, any>>; businesses: Array<Record<string, any>> } | null>(null)

  const load = useCallback(() => apiJson<Queue>('/api/biz/admin/queue').then(setQ).catch(e => setError(errorText(e, 'en'))), [])
  useEffect(() => { if (!getCurrentUser()) { router.replace('/login?next=/biz/admin'); return } void load() }, [load, router])

  const apps = useMemo(() => (q?.applications ?? []).slice().sort((a, b) => Date.parse(a.appliedAt) - Date.parse(b.appliedAt)), [q])
  const shownApps = apps.filter(a => filter === 'all' || (filter === 'ready' ? !a.missing.length : filter === 'waiting' ? a.missing.length > 0 : days(a.appliedAt) > 5))
  const app = apps.find(a => a.id === picked) ?? shownApps[0] ?? null
  const moneyCount = q ? q.money.payouts.length + q.money.cardRefunds.length + q.money.topUpReviews.length + q.money.problems.length + q.money.reconciliation.length + q.earlyPayouts.length : 0
  const eventsCount = q ? q.events.length + q.content.length : 0
  const reportsCount = q ? q.reports.length + q.support.length + q.fraud.accounts.length + q.fraud.businesses.length : 0
  const total = q ? apps.length + eventsCount + moneyCount + reportsCount + q.secondAdmin.length : 0

  const lookup = async () => { try { setFound(await apiJson(`/api/biz/admin/lookup?q=${encodeURIComponent(search)}`)) } catch (e) { setMsg(errorText(e, 'en')) } }
  const tagOf = (a: Queue['applications'][number]): { text: string; tone: Tone } => {
    if (!a.missing.length) return { text: 'Ready to approve', tone: 'ok' }
    if (days(a.appliedAt) > 5) return { text: `Over 5 days`, tone: 'bad' }
    if (days(a.appliedAt) < 1) return { text: 'New', tone: 'here' }
    return { text: `${a.missing.length} to do`, tone: 'due' }
  }

  const nav: Array<{ key: Section; label: string; icon: string; count: number }> = [
    { key: 'businesses', label: 'Businesses', icon: 'marketplace', count: apps.length + (q?.secondAdmin.length ?? 0) },
    { key: 'events', label: 'Events and changes', icon: 'ticket', count: eventsCount },
    { key: 'money', label: 'Money', icon: 'wallet', count: moneyCount },
    { key: 'reports', label: 'Reports and fraud', icon: 'flag', count: reportsCount },
    { key: 'lookup', label: 'Look up', icon: 'search', count: 0 },
  ]
  const row = (title: React.ReactNode, sub: React.ReactNode, actions: React.ReactNode, key: string) => (
    <div key={key} className="ui-row" style={{ flexWrap: 'wrap', gap: 10 }}>
      <span className="ui-row-main" style={{ minWidth: 220 }}><span className="ui-row-title">{title}</span><span className="ui-row-sub">{sub}</span></span>
      <span className="ui-hstack" style={{ flexWrap: 'wrap' }}>{actions}</span>
    </div>
  )
  const act = (a: Ask) => () => setAsk(a)

  return (
    <div className="biz-frame">
      <aside className="biz-side">
        <div className="ui-hstack" style={{ padding: '8px 6px 18px' }}>
          <span className="biz-admin-logo">ETA</span>
          <span><b style={{ display: 'block' }}>ETA Admin</b><span className="ui-small">{me?.role === 'ADMIN' ? `${me.name.split(' ')[0]} · admin` : 'Admins only'}</span></span>
        </div>
        <nav className="ui-stack" style={{ gap: 2 }} aria-label="ETA admin">
          {nav.map(n => (
            <button key={n.key} type="button" className="biz-nav" aria-current={section === n.key ? 'page' : undefined} onClick={() => setSection(n.key)}>
              <Icon name={n.icon} size={19} /><span className="ui-grow">{n.label}</span>{n.count > 0 && <span className="biz-badge">{n.count}</span>}
            </button>
          ))}
        </nav>
        <div style={{ marginTop: 'auto' }}><Button variant="outline" block href="/biz">Switch to business</Button></div>
      </aside>
      <div className="biz-body">
        <main className="biz-main"><div className="biz-phone-main ui-stack" style={{ gap: 18 }}>
          <div className="ui-phone-only ui-hstack"><Link href="/biz" className="ui-iconbtn" aria-label="Back"><Icon name="back" size={19} /></Link><b>ETA Admin</b></div>
          <div className="ui-between" style={{ alignItems: 'flex-end', flexWrap: 'wrap', gap: 12 }}>
            <div><span className="ui-eyebrow">ETA admin</span><h1 className="ui-t1 biz-h1">{q ? (section === 'businesses' ? `${apps.length} ${apps.length === 1 ? 'business' : 'businesses'} waiting` : `${total} things waiting`) : 'Queue'}</h1></div>
            <span className="ui-phone-only"><Segmented label="Section" value={section} onChange={setSection} options={nav.map(n => ({ value: n.key, label: n.label.split(' ')[0] }))} /></span>
          </div>
          {msg && <p role="status" className="ui-sub">{msg}</p>}
          {error && <ErrorBox text={error} onRetry={() => { setError(null); void load() }} />}
          {!q && !error && <SkeletonList rows={5} />}

          {q && <div className="ui-grid c4">
            <StatTile lift label="Waiting" value={apps.length} sub={apps[0] ? `oldest ${days(apps[0].appliedAt)} days · target 7` : 'none'} />
            <StatTile lift label="Ready to approve" value={apps.filter(a => !a.missing.length).length} />
            <StatTile lift label="Events and changes" value={eventsCount} sub="target 1 working day" />
            <StatTile lift label="Open reports" value={reportsCount} sub={`${q.reports.length} reports · ${q.support.length} support`} />
          </div>}

          {q && q.secondAdmin.length > 0 && section === 'businesses' && (
            <Card lift pad>
              <CardHeader title="Needs a second admin" sub="Target: same day" />
              <List>{q.secondAdmin.map(a => row(a.action.replace(/_/g, ' '), `${a.targetId}${a.data?.amountCents ? ` · ${usd(Number(a.data.amountCents))}` : ''} · “${a.reason}”`,
                a.mine ? <span className="ui-small">Waiting for another admin</span> : <><Button size="sm" onClick={act({ action: '', targetId: a.id, title: 'Approve', decide: { id: a.id, approve: true } })}>Approve</Button><Button size="sm" variant="quiet" onClick={act({ action: '', targetId: a.id, title: 'Reject', decide: { id: a.id, approve: false } })}>Reject</Button></>, a.id))}</List>
            </Card>
          )}

          {q && section === 'businesses' && (
            <div className="biz-cols c-side">
              <Card lift>
                <div className="ui-between" style={{ padding: '16px 20px', flexWrap: 'wrap', gap: 10 }}>
                  <b className="ui-t3">Queue</b>
                  <Chips label="Show">{(['all', 'ready', 'waiting', 'late'] as const).map(f => <Chip key={f} size="sm" on={filter === f} onClick={() => setFilter(f)}>{{ all: 'All', ready: 'Ready', waiting: 'Waiting on them', late: 'Over 5 days' }[f]}</Chip>)}</Chips>
                </div>
                {shownApps.length === 0
                  ? <EmptyState compact icon="check" title="Nothing here" text="New applications show here, oldest first." />
                  : <List>{shownApps.map(a => { const t = tagOf(a); return <ListRow key={a.id} lead={<Avatar name={a.name} size={40} />} title={a.name} sub={`${a.category.toLowerCase()} · ${town(a.city)} · applied ${days(a.appliedAt)} ${days(a.appliedAt) === 1 ? 'day' : 'days'} ago${a.broughtBy ? ` · via ${a.broughtBy}` : ''}`} trail={<StatusTag tone={t.tone}>{t.text}</StatusTag>} onClick={() => setPicked(a.id)} selected={app?.id === a.id} /> })}</List>}
              </Card>
              <aside className="ui-card lift pad" style={{ alignSelf: 'start', position: 'sticky', top: 16 }}>
                {app ? (
                  <div className="ui-stack">
                    <div className="ui-hstack"><Avatar name={app.name} size={52} /><span><b className="ui-t2" style={{ display: 'block' }}>{app.name}</b><span className="ui-small">{app.category.toLowerCase()} · {town(app.city)}</span></span></div>
                    <b>Checklist · {CHECKS.filter(c => !app.missing.includes(c)).length} of {CHECKS.length}</b>
                    <List line>{CHECKS.map(c => <ListRow key={c} lead={<span className="biz-num" data-on={!app.missing.includes(c) || undefined}>{app.missing.includes(c) ? '' : <Icon name="check" size={14} />}</span>} title={MISSING[c]} sub={app.missing.includes(c) ? (c === 'licence' && app.licenceUrl ? 'Uploaded · check it' : 'Not yet') : 'Done'} />)}</List>
                    <div className="ui-hstack" style={{ flexWrap: 'wrap' }}>
                      <Button size="sm" variant="outline" href={`/vendor/${app.id}`}>View page</Button>
                      {app.licenceUrl && !app.licenceCheckedAt && <><Button size="sm" variant="outline" href={app.licenceUrl} external>Licence</Button><Button size="sm" variant="quiet" onClick={act({ action: 'check_licence', targetId: app.id, title: `Licence OK for ${app.name}` })}>Licence OK</Button></>}
                    </div>
                    <Button disabled={app.missing.length > 0} onClick={act({ action: 'approve_business', targetId: app.id, title: `Approve ${app.name}` })}>{app.missing.length ? 'Approve once the checklist is done' : 'Approve'}</Button>
                    <Button variant="quiet" onClick={act({ action: 'decline_business', targetId: app.id, title: `Decline ${app.name}` })}>Decline</Button>
                    <span className="ui-small">Visit or call before approving. Target: 7 days.</span>
                  </div>
                ) : <EmptyState compact icon="check" title="All clear" />}
              </aside>
            </div>
          )}

          {q && section === 'events' && <>
            <Card lift pad><CardHeader title="Events to check" sub="Target: 1 working day" />
              {q.events.length ? <List>{q.events.map(e => row(e.title, `${e.promoterName ?? 'Promoter'} · ${new Date(e.startAt).toLocaleString('en-GB', { timeZone: 'America/Jamaica', dateStyle: 'medium', timeStyle: 'short' })}`,
                <><Button size="sm" onClick={act({ action: 'approve_event', targetId: e.id, title: `Approve ${e.title}` })}>Approve</Button><Button size="sm" variant="quiet" onClick={act({ action: 'reject_event', targetId: e.id, title: `Send back ${e.title}` })}>Send back</Button></>, e.id))}</List> : <EmptyState compact icon="ticket" title="No events waiting" />}
            </Card>
            <Card lift pad><CardHeader title="Name and location changes" sub="Target: 1 working day" />
              {q.content.length ? <List>{q.content.map(c => row(c.name, Object.entries(c.pendingChanges).map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`).join(' · '),
                <><Button size="sm" onClick={act({ action: 'approve_change', targetId: c.id, title: `Approve ${c.name}’s change` })}>Approve</Button><Button size="sm" variant="quiet" onClick={act({ action: 'reject_change', targetId: c.id, title: `Reject ${c.name}’s change` })}>Reject</Button></>, c.id))}</List> : <EmptyState compact icon="check" title="No changes waiting" />}
            </Card>
          </>}

          {q && section === 'money' && <>
            <Card lift pad>
              <CardHeader title="Payouts" sub="Target: Monday" action={<Button size="sm" variant="outline" onClick={act({ action: 'build_payout_batch', targetId: 'batch', title: 'Build this week’s payout batch' })}>Build this week’s batch</Button>} />
              {q.money.payouts.length ? <List>{q.money.payouts.map(p => row(`${p.vendor.name} · ${usd(p.cents)}`, `${p.vendor.bankName ?? 'bank'} ••${p.vendor.bankAccountLast4 ?? '—'} · batch ${p.batchDay}`,
                <Button size="sm" onClick={act({ action: 'mark_payout_paid', targetId: p.id, title: `Mark ${p.vendor.name}’s payout paid`, extra: 'reference' })}>Mark paid</Button>, p.id))}</List> : <EmptyState compact icon="wallet" title="No payouts waiting" />}
            </Card>
            {q.earlyPayouts.length > 0 && <Card lift pad><CardHeader title="Early payouts" /><List>{q.earlyPayouts.map(p => row(`${usd(p.cents)} · ${p.event.title}`, `asked ${days(p.createdAt)} days ago`,
              <><Button size="sm" onClick={act({ action: 'approve_early_payout', targetId: p.id, title: 'Approve early payout' })}>Approve</Button><Button size="sm" variant="quiet" onClick={act({ action: 'decline_early_payout', targetId: p.id, title: 'Decline early payout' })}>Decline</Button></>, p.id))}</List></Card>}
            {q.money.cardRefunds.length > 0 && <Card lift pad><CardHeader title="Card refunds" /><List>{q.money.cardRefunds.map(r => row(`${usd(r.cents)} · ${r.status === 'FAILED' ? 'failed to send' : 'needs a bank transfer'}`, `${r.userId}${r.error ? ` · ${r.error}` : ''}`,
              <>{r.status === 'FAILED' && <Button size="sm" variant="quiet" onClick={act({ action: 'retry_card_refund', targetId: r.id, title: 'Send the card refund again' })}>Send again</Button>}<Button size="sm" variant="quiet" onClick={act({ action: 'retry_card_refund', targetId: r.id, title: 'Refund sent by hand', extra: 'reference' })}>Sent by hand</Button></>, r.id))}</List></Card>}
            {q.money.topUpReviews.length > 0 && <Card lift pad><CardHeader title="Top-ups that don’t match" /><List>{q.money.topUpReviews.map(t => row(`Asked ${usd(t.amountCents + t.feeCents)} · WiPay confirmed ${usd(t.confirmedCents ?? 0)}`, t.userId,
              <><Button size="sm" onClick={act({ action: 'release_topup', targetId: t.id, title: 'Credit what WiPay confirmed' })}>Credit confirmed</Button><Button size="sm" variant="quiet" onClick={act({ action: 'reject_topup', targetId: t.id, title: 'Refuse top-up' })}>Refuse</Button></>, t.id))}</List></Card>}
            {q.money.problems.length > 0 && <Card lift pad><CardHeader title="Problems not answered in 48 h" /><List>{q.money.problems.map(p => row(`Payment ${p.transactionId}`, `“${p.note}”`,
              <><Button size="sm" variant="quiet" onClick={act({ action: 'refund_payment', targetId: p.transactionId, title: 'Refund this payment', extra: 'cents' })}>Refund</Button><Button size="sm" variant="quiet" onClick={act({ action: 'resolve_problem', targetId: p.id, title: 'Resolve the problem' })}>Resolve</Button></>, p.id))}</List></Card>}
            {q.money.reconciliation.length > 0 && <Card lift pad><CardHeader title="Reconciliation" /><List>{q.money.reconciliation.map(r => row(`${r.day} doesn’t match`, `ETA ${usd(r.ourCents)} · WiPay ${usd(r.wipayCents)}`, null, r.id))}</List></Card>}
          </>}

          {q && section === 'reports' && <>
            <Card lift pad><CardHeader title="Fraud" sub="Target: same day" />
              {q.fraud.businesses.length + q.fraud.accounts.length === 0 ? <EmptyState compact icon="shield" title="Nothing paused" /> : <List>
                {q.fraud.businesses.map(b => row(b.name, `paused${b.fraudReview ? ' · fraud review' : ''}${b.stateReason ? ` · ${b.stateReason}` : ''}`,
                  <><Button size="sm" variant="quiet" onClick={act({ action: 'unpause_business', targetId: b.id, title: `Unpause ${b.name}` })}>Unpause</Button><Button size="sm" variant="danger" onClick={act({ action: 'remove_business', targetId: b.id, title: `Remove ${b.name}` })}>Remove</Button></>, b.id))}
                {q.fraud.accounts.map(u => row(u.name, `${u.email} · ${u.pausedReason ?? 'paused'}`, <Button size="sm" variant="quiet" onClick={act({ action: 'unpause_account', targetId: u.id, title: `Unpause ${u.name}` })}>Unpause</Button>, u.id))}
              </List>}
            </Card>
            <Card lift pad><CardHeader title="Reports" sub="Target: 1 working day" />{q.reports.length ? <List>{q.reports.map(r => row(`${r.targetType.toLowerCase()} ${r.targetId}`, r.reason, null, r.id))}</List> : <EmptyState compact icon="flag" title="No reports" />}</Card>
            <Card lift pad><CardHeader title="Support" sub="Target: same day" />{q.support.length ? <List>{q.support.map(s => row(s.kind, `${s.userId ?? 'guest'}${s.note ? ` · ${s.note}` : ''}`, null, s.id))}</List> : <EmptyState compact icon="message" title="Nothing waiting" />}</Card>
          </>}

          {section === 'lookup' && (
            <Card lift pad>
              <CardHeader title="Look up a guest or business" sub="By name, email, phone or id" />
              <form className="ui-hstack" onSubmit={e => { e.preventDefault(); void lookup() }}>
                <span className="ui-grow"><SearchField label="Look up" value={search} onChange={setSearch} kbd={null} placeholder="Name, email, phone or id" /></span>
                <Button type="submit" variant="quiet" disabled={search.trim().length < 2}>Find</Button>
              </form>
              {found && <div className="ui-stack" style={{ marginTop: 14 }}>
                {found.people.length + found.businesses.length === 0 && <EmptyState compact icon="search" title="Nobody found" />}
                {found.people.map(p => (
                  <details key={p.id} className="ui-card line pad"><summary><b>{p.name}</b> · {p.email}{p.phone ? ` · ${p.phone}` : ''} · wallet US${Number(p.walletBalance).toFixed(2)} · {p.points} points{p.pausedAt ? ' · paused' : ''}</summary>
                    <pre className="biz-pre">{JSON.stringify({ transactions: p.transactions, bookings: p.bookings, tickets: p.tickets, points: p.pointsLedger }, null, 2)}</pre></details>
                ))}
                {found.businesses.map(b => (
                  <details key={b.id} className="ui-card line pad"><summary><b>{b.name}</b> · {String(b.state).toLowerCase()} · {town(String(b.city))}{b.fraudReview ? ' · fraud review' : ''}</summary>
                    <pre className="biz-pre">{JSON.stringify({ members: b.members, transactions: b.transactions, payoutHoldUntil: b.payoutHoldUntil }, null, 2)}</pre></details>
                ))}
              </div>}
            </Card>
          )}
        </div></main>
      </div>
      <ReasonSheet ask={ask} onClose={() => setAsk(null)} onDone={text => { setAsk(null); setMsg(text); void load() }} />
    </div>
  )
}

/** Every admin action needs a reason, logged with the admin's name. */
function ReasonSheet({ ask, onClose, onDone }: { ask: Ask | null; onClose: () => void; onDone: (text: string) => void }) {
  const [reason, setReason] = useState('')
  const [extra, setExtra] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => { setReason(''); setExtra(''); setError(null) }, [ask])
  if (!ask) return null
  const go = async () => {
    setBusy(true); setError(null)
    try {
      if (ask.decide) { await apiJson(`/api/biz/admin/actions/${ask.decide.id}`, { body: { approve: ask.decide.approve, reason } }); onDone('Done.'); return }
      const data = { ...(ask.data ?? {}), ...(ask.extra === 'reference' ? { reference: extra.trim() } : {}), ...(ask.extra === 'cents' ? { amountCents: Math.round(Number(extra) * 100) } : {}) }
      const r = await apiJson<{ status: string }>('/api/biz/admin/actions', { body: { action: ask.action, targetId: ask.targetId, reason, data: Object.keys(data).length ? data : undefined } })
      onDone(r.status === 'PENDING' ? 'Waiting for a second admin to approve.' : 'Done.')
    } catch (e) { setError(errorText(e, 'en')) } finally { setBusy(false) }
  }
  const extraOk = !ask.extra || (ask.extra === 'reference' ? extra.trim().length > 0 : Number(extra) > 0)
  return (
    <Sheet open onClose={onClose} title={ask.title} sub="Logged with your name." footer={<Button block loading={busy} disabled={reason.trim().length < 3 || !extraOk} onClick={() => void go()}>Confirm</Button>}>
      <div className="ui-stack">
        {ask.extra === 'reference' && <Field label="Bank transfer reference" value={extra} onChange={e => setExtra(e.target.value)} />}
        {ask.extra === 'cents' && <Field label="Refund (US$)" inputMode="decimal" value={extra} onChange={e => setExtra(e.target.value.replace(/[^\d.]/g, ''))} />}
        <TextArea label="Reason" rows={3} value={reason} maxLength={500} onChange={e => setReason(e.target.value)} placeholder="Checked by phone with the owner" />
        {error && <p role="alert" className="ui-field-error">{error}</p>}
      </div>
    </Sheet>
  )
}
