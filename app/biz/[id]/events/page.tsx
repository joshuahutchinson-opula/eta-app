'use client'

// Events (Spec 5, redesign "Events"): coming up, drafts and past, each with
// its date, sales and state. A new event is checked by ETA before it's
// published. Door staff see live events and a way into Door mode.
import { useEffect, useState } from 'react'
import { errorText } from '@/lib/errors'
import { Button, EmptyState, ErrorBox, IconButton, List, ListRow, NoAccess, Segmented, SkeletonList, StatusTag, type Tone } from '@/components/ui'
import { apiJson, jmClock, jmDayKey, jmDayLabel, useBiz, useMoney, PageHead } from '../../biz-ui'

interface Row { id: string; title: string; startAt: string; endAt: string; venueName: string; status: string; types?: { id: string; name: string; quantity: number; taken: number; priceCents?: number; endedAt: string | null }[] }

export default function EventsScreen({ params }: { params: { id: string } }) {
  const { biz, can } = useBiz()
  const money = useMoney()
  const [events, setEvents] = useState<Row[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [tab, setTab] = useState<'coming' | 'drafts' | 'past'>('coming')
  const load = () => apiJson<{ events: Row[] }>(`/api/biz/${params.id}/events`).then(r => setEvents(r.events))
  useEffect(() => { if (biz) load().catch(e => setError(errorText(e, 'en'))) }, [biz]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!biz) return null
  if (!can('door') && !can('take_payments')) return <NoAccess />
  const manage = can('edit_listing')
  const now = Date.now()
  const shown = (events ?? []).filter(e => {
    const over = Date.parse(e.endAt) < now || e.status === 'CANCELLED'
    if (tab === 'past') return over
    if (tab === 'drafts') return !over && (e.status === 'DRAFT' || e.status === 'IN_REVIEW')
    return !over && e.status === 'LIVE'
  }).sort((a, b) => (tab === 'past' ? Date.parse(b.startAt) - Date.parse(a.startAt) : Date.parse(a.startAt) - Date.parse(b.startAt)))

  const tagOf = (e: Row): { text: string; tone: Tone } => {
    if (e.status === 'CANCELLED') return { text: 'Cancelled', tone: 'bad' }
    if (e.status === 'IN_REVIEW') return { text: 'In review', tone: 'due' }
    if (e.status === 'DRAFT') return { text: 'Draft', tone: 'here' }
    if (Date.parse(e.endAt) < now) return { text: 'Done', tone: 'here' }
    if (Date.parse(e.startAt) <= now) return { text: 'On now', tone: 'req' }
    if (jmDayKey(e.startAt) === jmDayKey()) return { text: 'Tonight', tone: 'req' }
    const left = (e.types ?? []).reduce((n, t) => n + (t.endedAt ? 0 : t.quantity - t.taken), 0)
    return e.types && left <= 0 ? { text: 'Sold out', tone: 'ok' } : { text: 'On sale', tone: 'ok' }
  }
  const subOf = (e: Row) => {
    if (e.status === 'IN_REVIEW') return 'Waiting for ETA’s check'
    if (e.status === 'DRAFT') return 'Not sent to ETA yet'
    const sold = (e.types ?? []).reduce((n, t) => n + t.taken, 0), total = (e.types ?? []).reduce((n, t) => n + t.quantity, 0)
    const taken = (e.types ?? []).reduce((n, t) => n + t.taken * (t.priceCents ?? 0), 0)
    const day = jmDayKey(e.startAt) === jmDayKey() ? `Tonight ${jmClock(e.startAt)}` : `${jmDayLabel(e.startAt, { weekday: 'short' })} ${jmClock(e.startAt)}`
    return [day, total ? (can('see_money') && taken && tab !== 'coming' ? `${money(taken)} sold` : `${sold} / ${total} sold`) : e.venueName].join(' · ')
  }

  return (
    <div className="ui-stack" style={{ maxWidth: 760, gap: 16 }}>
      <PageHead back={`/biz/${params.id}/menu`} title="Events" actions={manage ? <>
        <span className="ui-phone-only"><IconButton icon="plus" label="New event" href={`/biz/${params.id}/events/new`} /></span>
        <span className="ui-wide-only"><Button icon="plus" href={`/biz/${params.id}/events/new`}>New event</Button></span>
      </> : undefined} />
      <Segmented label="Show" value={tab} onChange={setTab} options={[{ value: 'coming', label: 'Coming up' }, ...(manage ? [{ value: 'drafts' as const, label: 'Drafts' }] : []), { value: 'past', label: 'Past' }]} />
      {error && <ErrorBox text={error} onRetry={() => load().catch(e => setError(errorText(e, 'en')))} />}
      {!events && !error && <SkeletonList rows={3} />}
      {events && (shown.length === 0
        ? <EmptyState icon="ticket" title={tab === 'coming' ? 'No events coming up' : tab === 'drafts' ? 'No drafts' : 'No past events'} text={manage && tab !== 'past' ? 'Sell tickets on ETA: guests pay from their wallet and get a QR for the door.' : undefined}
            action={manage && tab !== 'past' ? <Button icon="plus" href={`/biz/${params.id}/events/new`}>New event</Button> : undefined} />
        : <List>
            {shown.map(e => {
              const t = tagOf(e)
              return (
                <ListRow key={e.id} lead={<span className="biz-datebadge"><b>{Number(jmDayKey(e.startAt).slice(8))}</b><span>{jmDayLabel(e.startAt, { month: 'short' }).toUpperCase()}</span></span>}
                  title={e.title} sub={subOf(e)} trail={<StatusTag tone={t.tone}>{t.text}</StatusTag>}
                  href={manage || can('see_money') ? `/biz/${params.id}/events/${e.id}` : e.status === 'LIVE' ? `/biz/${params.id}/events/${e.id}/door` : undefined} />
              )
            })}
          </List>)}
      <p className="ui-small">Ticket money is held until each event has happened, then paid out with your Monday payout.</p>
    </div>
  )
}
