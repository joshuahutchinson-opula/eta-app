'use client'

// Team (redesign "Web · Team"), owners only: everyone who works here with
// their role and what they took today, what each role can do, inviting
// someone with their ETA email, and changing a role, a manager's refund
// limit and money access, or removing someone at once. Bank details, the
// agreement, the licence and closing moved to Settings.
import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { errorText } from '@/lib/errors'
import { Avatar, Banner, Button, Card, CardHeader, EmptyState, ErrorBox, Field, List, NoAccess, Segmented, Sheet, SkeletonList, StatusTag, ToggleRow, type Tone } from '@/components/ui'
import { apiJson, useBiz, useMoney, MoneyField, PageHead } from '../../biz-ui'

interface Member { userId: string; name: string; email: string; role: 'OWNER' | 'MANAGER' | 'STAFF' | 'DOOR'; refundLimitCents: number | null; canSeeMoney: boolean }
type Role = Member['role']
const ROLE: Record<Role, { text: string; tone: Tone }> = { OWNER: { text: 'Owner', tone: 'req' }, MANAGER: { text: 'Manager', tone: 'due' }, STAFF: { text: 'Staff', tone: 'here' }, DOOR: { text: 'Door', tone: 'here' } }
const short = (name: string) => { const p = name.trim().split(/\s+/); return p.length > 1 ? `${p[0]} ${p[p.length - 1][0]}.` : p[0] }

export default function TeamScreen({ params }: { params: { id: string } }) {
  const { biz, can } = useBiz()
  const money = useMoney()
  const welcome = useSearchParams().get('welcome') === '1'
  const [staff, setStaff] = useState<Member[] | null>(null)
  const [takings, setTakings] = useState<Record<string, number>>({})
  const [error, setError] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [invite, setInvite] = useState({ email: '', role: 'STAFF' as Role })
  const [inviting, setInviting] = useState(false)
  const [busy, setBusy] = useState(false)
  const [edit, setEdit] = useState<Member | null>(null)

  const load = useCallback(async () => {
    setError(null)
    const s = await apiJson<{ staff: Member[] }>(`/api/biz/${params.id}/staff`)
    setStaff(s.staff)
    apiJson<{ payments: Array<{ type: string; amountCents: number; staff: string | null }> }>(`/api/biz/${params.id}/today`).then(t => {
      const by: Record<string, number> = {}
      for (const p of t.payments) if (p.type === 'PAYMENT' && p.staff) by[p.staff] = (by[p.staff] ?? 0) + p.amountCents
      setTakings(by)
    }).catch(() => {})
  }, [params.id])
  useEffect(() => { if (biz && can('owner')) load().catch(e => setError(errorText(e, 'en'))) }, [biz, can, load])

  if (!biz) return null
  if (!can('owner')) return <NoAccess />

  const add = async () => {
    setBusy(true); setMsg(null)
    try { await apiJson(`/api/biz/${params.id}/staff`, { body: { email: invite.email.trim(), role: invite.role } }); setMsg(`Added. ${invite.email} can use ${biz.name} now; we emailed them.`); setInvite({ email: '', role: 'STAFF' }); setInviting(false); await load() }
    catch (e) { setMsg(errorText(e, 'en')) } finally { setBusy(false) }
  }

  const inviteForm = (
    <div className="ui-stack">
      <Field label="Their ETA email" type="email" autoComplete="off" value={invite.email} onChange={e => setInvite({ ...invite, email: e.target.value })} placeholder="name@example.com" />
      <Segmented label="Role" value={invite.role} onChange={role => setInvite({ ...invite, role })} options={[{ value: 'MANAGER', label: 'Manager' }, { value: 'STAFF', label: 'Staff' }, { value: 'DOOR', label: 'Door' }]} />
      <Button loading={busy} disabled={!/\S+@\S+\.\S+/.test(invite.email)} onClick={() => void add()}>Add to the team</Button>
      <span className="ui-small">They join with their own ETA account. No account yet? Ask them to sign up first.</span>
      {msg && <p role="status" className="ui-sub">{msg}</p>}
    </div>
  )

  return (
    <div className="ui-stack" style={{ gap: 18 }}>
      <PageHead back={`/biz/${params.id}/menu`} eyebrow="Team" title={staff ? `${staff.length} ${staff.length === 1 ? 'person runs' : 'people run'} ${biz.name}` : 'Team'}
        actions={<Button icon="plus" onClick={() => setInviting(true)}>Invite someone</Button>} />
      {welcome && <Banner tone="ok" icon="check">You’ve applied. While ETA checks your business, add your team and <a className="ui-link" href={`/biz/${params.id}/listing`}>finish your page</a>.</Banner>}
      {error && <ErrorBox text={error} onRetry={() => load().catch(e => setError(errorText(e, 'en')))} />}
      {!staff && !error && <SkeletonList rows={3} />}
      {staff && (
        <div className="biz-team-grid">
          {staff.map(m => {
            const took = takings[short(m.name)]
            return (
              <Card key={m.userId} lift pad className="ui-stack" style={{ gap: 6 }}>
                <Avatar name={m.name} size={48} />
                <b className="ui-t3">{m.name}</b>
                <span className="ui-small ui-trunc">{m.role === 'DOOR' ? 'Door mode at events' : took ? `${money(took)} taken today` : m.email}</span>
                <div className="ui-between" style={{ marginTop: 6 }}>
                  <StatusTag tone={ROLE[m.role].tone}>{ROLE[m.role].text}</StatusTag>
                  <Button size="sm" variant="outline" onClick={() => setEdit({ ...m })}>Edit</Button>
                </div>
              </Card>
            )
          })}
        </div>
      )}
      <div className="biz-cols c-2-1">
        <Card lift>
          <div style={{ padding: '16px 20px' }}><b className="ui-t3">What each role can do</b></div>
          <table className="biz-table">
            <thead><tr><th>Job</th><th>Owner</th><th>Manager</th><th>Staff</th><th>Door</th></tr></thead>
            <tbody>
              <tr><td>Get paid, make a bill</td><td>✓</td><td>✓</td><td>✓</td><td>—</td></tr>
              <tr><td>Answer bookings</td><td>✓</td><td>✓</td><td>✓</td><td>—</td></tr>
              <tr><td>Door mode</td><td>✓</td><td>✓</td><td>✓</td><td>✓</td></tr>
              <tr><td>Edit listing, deals, events</td><td>✓</td><td>✓</td><td>—</td><td>—</td></tr>
              <tr><td>Refunds</td><td>✓</td><td>Up to their limit</td><td>—</td><td>—</td></tr>
              <tr><td>Money and payouts</td><td>✓</td><td>If allowed</td><td>—</td><td>—</td></tr>
              <tr><td>Team, bank, close business</td><td>✓</td><td>—</td><td>—</td><td>—</td></tr>
            </tbody>
          </table>
        </Card>
        <Card lift pad className="ui-wide-only">
          <CardHeader title="Invite by email" />
          {inviteForm}
        </Card>
      </div>
      {staff?.length === 1 && <EmptyState compact icon="users" title="Just you so far" text="Add the people who take payments, answer bookings or work the door." />}

      <Sheet open={inviting} onClose={() => setInviting(false)} title="Invite someone">{inviteForm}</Sheet>
      <EditMember vendorId={params.id} m={edit} onClose={() => setEdit(null)} onDone={() => { setEdit(null); void load() }} />
    </div>
  )
}

function EditMember({ vendorId, m, onClose, onDone }: { vendorId: string; m: Member | null; onClose: () => void; onDone: () => void }) {
  const [d, setD] = useState<Member | null>(m)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => { setD(m); setError(null) }, [m])
  if (!m || !d) return null
  const save = async () => {
    setBusy(true); setError(null)
    try { await apiJson(`/api/biz/${vendorId}/staff`, { method: 'PATCH', body: { userId: m.userId, role: d.role, ...(d.role === 'MANAGER' ? { refundLimitCents: d.refundLimitCents ?? 0, canSeeMoney: d.canSeeMoney } : {}) } }); onDone() }
    catch (e) { setError(errorText(e, 'en')) } finally { setBusy(false) }
  }
  const remove = async () => {
    if (!window.confirm(`Remove ${m.name}? Their access stops now.`)) return
    setBusy(true); setError(null)
    try { await apiJson(`/api/biz/${vendorId}/staff`, { method: 'DELETE', body: { userId: m.userId } }); onDone() }
    catch (e) { setError(errorText(e, 'en')) } finally { setBusy(false) }
  }
  return (
    <Sheet open onClose={onClose} title={m.name} sub={m.email}
      footer={<div className="ui-hstack"><Button className="ui-grow" loading={busy} onClick={() => void save()}>Save</Button><Button variant="danger" onClick={() => void remove()}>Remove</Button></div>}>
      <div className="ui-stack">
        <Segmented label="Role" value={d.role} onChange={role => setD({ ...d, role })} options={[{ value: 'OWNER', label: 'Owner' }, { value: 'MANAGER', label: 'Manager' }, { value: 'STAFF', label: 'Staff' }, { value: 'DOOR', label: 'Door' }]} />
        {d.role === 'MANAGER' && (
          <>
            <MoneyField label="Refunds up to" usd={d.refundLimitCents != null ? d.refundLimitCents / 100 : null} onUsd={usd => setD({ ...d, refundLimitCents: Math.round((usd ?? 0) * 100) })} hint="Per refund. Owners can refund any amount." />
            <List line><ToggleRow title="Can see money" sub="Money, payouts and statements" checked={d.canSeeMoney} onChange={canSeeMoney => setD({ ...d, canSeeMoney })} /></List>
          </>
        )}
        {error && <p role="alert" className="ui-field-error">{error}</p>}
      </div>
    </Sheet>
  )
}
