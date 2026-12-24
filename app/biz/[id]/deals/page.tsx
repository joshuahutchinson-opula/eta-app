'use client'

// Deals and rewards (redesign "Deals and rewards"): flash deals with how
// many guests claimed and used each, and points rewards guests buy with
// their ETA points at this business, each with its daily and monthly caps.
import { useCallback, useEffect, useState } from 'react'
import { errorText } from '@/lib/errors'
import { Button, Card, EmptyState, ErrorBox, Field, NoAccess, Segmented, Sheet, SkeletonList, StatTile, StatusTag, TextArea, Toggle } from '@/components/ui'
import { apiJson, jmClock, jmDayLabel, jmDayKey, useBiz, PageHead } from '../../biz-ui'
import type { Deal } from '../../listing-lib'

interface Reward { id: string; name: string; description: string; cost: number; active: boolean; dailyCap: number; monthlyBudget: number; redeemedToday: number; redeemedThisMonth: number; ownedByVendor: boolean }

const endText = (iso: string) => jmDayKey(iso) === jmDayKey() ? `ends today ${jmClock(iso)}` : `ends ${jmDayLabel(iso, { weekday: 'short', day: 'numeric', month: 'short' })}, ${jmClock(iso)}`

export default function DealsScreen({ params }: { params: { id: string } }) {
  const { biz, can } = useBiz()
  const [tab, setTab] = useState<'deals' | 'rewards'>('deals')
  const [deals, setDeals] = useState<Deal[] | null>(null)
  const [rewards, setRewards] = useState<Reward[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [newDeal, setNewDeal] = useState(false)
  const [newReward, setNewReward] = useState(false)

  const load = useCallback(async () => {
    setError(null)
    const [d, r] = await Promise.all([
      apiJson<{ deals: Deal[] }>(`/api/biz/${params.id}/deals`),
      apiJson<{ rewards: Reward[] }>(`/api/vendor-app/vendors/${params.id}/rewards`),
    ])
    setDeals(d.deals); setRewards(r.rewards)
  }, [params.id])
  useEffect(() => { if (biz && can('edit_listing')) load().catch(e => setError(errorText(e, 'en'))) }, [biz, can, load])

  if (!biz) return null
  if (!can('edit_listing')) return <NoAccess />

  const end = async (d: Deal) => {
    if (!window.confirm(`End “${d.deal}” now? Guests who claimed it keep their code.`)) return
    try { await apiJson(`/api/biz/${params.id}/deals/${d.id}`, { method: 'DELETE' }); await load() } catch (e) { setError(errorText(e, 'en')) }
  }
  const toggle = async (r: Reward, active: boolean) => {
    try { await apiJson(`/api/vendor-app/rewards/${r.id}`, { method: 'PATCH', body: { active } }); await load() } catch (e) { setError(errorText(e, 'en')) }
  }

  return (
    <div className="ui-stack" style={{ maxWidth: 720, gap: 16 }}>
      <PageHead back={`/biz/${params.id}/listing`} title="Deals and rewards" actions={<span className="ui-wide-only"><Button icon="plus" onClick={() => tab === 'deals' ? setNewDeal(true) : setNewReward(true)}>{tab === 'deals' ? 'New deal' : 'New reward'}</Button></span>} />
      <Segmented label="Show" value={tab} onChange={setTab} options={[{ value: 'deals', label: 'Deals' }, { value: 'rewards', label: 'Points rewards' }]} />
      {error && <ErrorBox text={error} onRetry={() => load().catch(e => setError(errorText(e, 'en')))} />}
      {!deals && !error && <SkeletonList rows={3} />}

      {tab === 'deals' && deals && (deals.length === 0
        ? <EmptyState icon="flame" title="No deals yet" text="A deal shows on your page and in Market, and guests nearby who saved you hear about it." />
        : deals.map(d => (
            <Card key={d.id} lift>
              <div className="ui-card pad" style={{ background: 'transparent' }}>
                <div className="ui-between"><span className="ui-t3">{d.deal}</span><StatusTag tone={d.live ? 'ok' : 'here'}>{d.live ? 'Live' : 'Ended'}</StatusTag></div>
                <div className="ui-grid c2" style={{ margin: '12px 0' }}>
                  <StatTile label="claimed" value={d.claimed} />
                  <StatTile label="used" value={d.used} />
                </div>
                <div className="ui-between">
                  <span className="ui-small">{d.live ? endText(d.expires) : `ended ${jmDayLabel(d.expires, { day: 'numeric', month: 'short' })}`}</span>
                  {d.live && <Button size="sm" variant="quiet" onClick={() => void end(d)}>End now</Button>}
                </div>
              </div>
            </Card>
          )))}

      {tab === 'rewards' && rewards && (rewards.length === 0
        ? <EmptyState icon="gift" title="No points rewards yet" text="Guests spend their ETA points on a reward at your place. You set how many a day and a month." />
        : rewards.map(r => (
            <Card key={r.id} pad lift>
              <div className="ui-hstack">
                <span className="ui-grow"><span className="ui-t3" style={{ display: 'block' }}>{r.name}</span><span className="ui-small">Reward · {r.cost} points · {r.redeemedToday} of {r.dailyCap} today · {r.redeemedThisMonth} of {r.monthlyBudget} this month</span></span>
                {r.ownedByVendor ? <Toggle label={`${r.name} on`} checked={r.active} onChange={v => void toggle(r, v)} /> : <StatusTag tone={r.active ? 'ok' : 'here'}>{r.active ? 'Live' : 'Off'}</StatusTag>}
              </div>
            </Card>
          )))}

      <p className="ui-small">{tab === 'deals' ? 'Deals show to guests the moment you add them.' : 'Vouchers already given to guests stay valid if you switch a reward off.'}</p>
      <div className="ui-phone-only"><Button block icon="plus" onClick={() => tab === 'deals' ? setNewDeal(true) : setNewReward(true)}>{tab === 'deals' ? 'New deal' : 'New reward'}</Button></div>

      <NewDeal open={newDeal} onClose={() => setNewDeal(false)} vendorId={params.id} onDone={() => { setNewDeal(false); void load() }} />
      <NewReward open={newReward} onClose={() => setNewReward(false)} vendorId={params.id} onDone={() => { setNewReward(false); setTab('rewards'); void load() }} />
    </div>
  )
}

function NewDeal({ open, onClose, vendorId, onDone }: { open: boolean; onClose: () => void; vendorId: string; onDone: () => void }) {
  const [deal, setDeal] = useState('')
  const [day, setDay] = useState(jmDayKey())
  const [until, setUntil] = useState('18:00')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => { if (open) { setDeal(''); setDay(jmDayKey()); setError(null) } }, [open])
  const save = async () => {
    setBusy(true); setError(null)
    try { await apiJson(`/api/biz/${vendorId}/deals`, { body: { deal: deal.trim(), expires: `${day}T${until}:00-05:00` } }); onDone() }
    catch (e) { setError(errorText(e, 'en')) } finally { setBusy(false) }
  }
  return (
    <Sheet open={open} onClose={onClose} title="New deal" sub="Short and clear: what, and when." footer={<Button block loading={busy} disabled={!deal.trim()} onClick={() => void save()}>Start the deal</Button>}>
      <div className="ui-stack">
        <Field label="The deal" placeholder="2-for-1 rum punch, 4–6" value={deal} maxLength={140} onChange={e => setDeal(e.target.value)} />
        <div className="ui-grid c2">
          <Field label="Ends on" type="date" min={jmDayKey()} value={day} onChange={e => setDay(e.target.value)} />
          <Field label="At" type="time" value={until} onChange={e => setUntil(e.target.value)} />
        </div>
        {error && <p role="alert" className="ui-field-error">{error}</p>}
      </div>
    </Sheet>
  )
}

function NewReward({ open, onClose, vendorId, onDone }: { open: boolean; onClose: () => void; vendorId: string; onDone: () => void }) {
  const [f, setF] = useState({ name: '', description: '', cost: '150', dailyCap: '10', monthlyBudget: '100' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => { if (open) { setF({ name: '', description: '', cost: '150', dailyCap: '10', monthlyBudget: '100' }); setError(null) } }, [open])
  const num = (s: string) => Number(s.replace(/\D/g, '')) || 0
  const save = async () => {
    setBusy(true); setError(null)
    try { await apiJson(`/api/vendor-app/vendors/${vendorId}/rewards`, { body: { name: f.name.trim(), description: f.description.trim(), cost: num(f.cost), dailyCap: num(f.dailyCap), monthlyBudget: num(f.monthlyBudget) } }); onDone() }
    catch (e) { setError(errorText(e, 'en')) } finally { setBusy(false) }
  }
  return (
    <Sheet open={open} onClose={onClose} title="New points reward" sub="You give it; guests pay for it with ETA points." footer={<Button block loading={busy} disabled={f.name.trim().length < 3 || f.description.trim().length < 3} onClick={() => void save()}>Add reward</Button>}>
      <div className="ui-stack">
        <Field label="Reward" placeholder="Free festival with any jerk plate" value={f.name} maxLength={80} onChange={e => setF({ ...f, name: e.target.value })} />
        <TextArea label="How it works" rows={2} value={f.description} maxLength={300} onChange={e => setF({ ...f, description: e.target.value })} />
        <div className="ui-grid c3">
          <Field label="Points" inputMode="numeric" value={f.cost} onChange={e => setF({ ...f, cost: e.target.value })} />
          <Field label="Up to a day" inputMode="numeric" value={f.dailyCap} onChange={e => setF({ ...f, dailyCap: e.target.value })} />
          <Field label="Up to a month" inputMode="numeric" value={f.monthlyBudget} onChange={e => setF({ ...f, monthlyBudget: e.target.value })} />
        </div>
        {error && <p role="alert" className="ui-field-error">{error}</p>}
      </div>
    </Sheet>
  )
}
