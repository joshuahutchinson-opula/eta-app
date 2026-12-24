'use client'

// Menu (redesign "Menu", the phone's fifth tab): everything that isn't on
// the other four tabs. On the web the sidebar holds these, so this page
// sends you to Today.
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import Icon from '@/lib/icons'
import { Avatar, Card, List, ListRow, useWide } from '@/components/ui'
import { apiJson, useBiz, SwitchSheet } from '../../biz-ui'

const ROLE_TEXT: Record<string, string> = { OWNER: 'You’re the owner', MANAGER: 'You’re a manager', STAFF: 'You’re on the team', DOOR: 'You work the door' }

export default function MenuScreen({ params }: { params: { id: string } }) {
  const { biz, can } = useBiz()
  const wide = useWide()
  const router = useRouter()
  const [events, setEvents] = useState<number | null>(null)
  const [deals, setDeals] = useState<number | null>(null)
  const [staff, setStaff] = useState<string[] | null>(null)
  const [switching, setSwitching] = useState(false)

  useEffect(() => { if (wide) router.replace(`/biz/${params.id}`) }, [wide, router, params.id])
  useEffect(() => {
    if (!biz) return
    apiJson<{ events: Array<{ startAt: string; status: string }> }>(`/api/biz/${params.id}/events`).then(r => setEvents(r.events.filter(e => e.status !== 'CANCELLED' && Date.parse(e.startAt) > Date.now()).length)).catch(() => setEvents(null))
    if (can('edit_listing')) apiJson<{ deals: Array<{ live: boolean }> }>(`/api/biz/${params.id}/deals`).then(r => setDeals(r.deals.filter(d => d.live).length)).catch(() => {})
    if (can('owner')) apiJson<{ staff: Array<{ name: string; role: string }> }>(`/api/biz/${params.id}/staff`).then(r => setStaff(r.staff.filter(s => s.role !== 'OWNER').map(s => s.name.split(' ')[0]))).catch(() => {})
  }, [biz, can, params.id])

  if (!biz) return null
  const lead = (icon: string) => <span className="biz-menu-ic"><Icon name={icon} size={18} /></span>

  return (
    <div className="ui-stack" style={{ gap: 14 }}>
      <h1 className="ui-t1">Menu</h1>
      <Card pad>
        <div className="ui-hstack" style={{ gap: 14 }}>
          <Avatar name={biz.name} src={biz.images[0]} size={56} />
          <span className="ui-grow"><span className="ui-t2" style={{ display: 'block' }}>{biz.name}</span><span className="ui-small">{ROLE_TEXT[biz.role ?? ''] ?? 'ETA admin'}</span></span>
        </div>
      </Card>
      <button type="button" className="ui-btn quiet block" onClick={() => setSwitching(true)} style={{ justifyContent: 'space-between' }}>
        <span className="ui-hstack"><Icon name="shuffle" size={18} />Switch to your guest account</span><Icon name="chevronRight" size={16} />
      </button>
      <List>
        {(can('door') || can('take_payments')) && <ListRow lead={lead('ticket')} title="Events" sub={events === null ? 'Tickets, guest list, door' : events ? `${events} coming up` : 'None coming up'} chevron href={`/biz/${params.id}/events`} />}
        {can('edit_listing') && <ListRow lead={lead('flame')} title="Deals and rewards" sub={deals === null ? 'Deals and points rewards' : `${deals} live`} chevron href={`/biz/${params.id}/deals`} />}
        {can('bookings') && <ListRow lead={lead('calendar')} title="Bookings settings" sub="Times, places, payment, cancelling" chevron href={`/biz/${params.id}/availability`} />}
        {can('owner') && <ListRow lead={lead('users')} title="Team" sub={staff === null ? 'Who works here' : staff.length ? `${staff.slice(0, 2).join(', ')}${staff.length > 2 ? ` +${staff.length - 2}` : ''} · ${staff.length} staff` : 'Just you'} chevron href={`/biz/${params.id}/team`} />}
        {can('owner') && <ListRow lead={lead('card')} title="Bank and payouts" sub={biz.bank ? `${biz.bank.bank} ••• ${biz.bank.last4}` : 'Add your bank to be paid'} chevron href={`/biz/${params.id}/settings#bank`} />}
        <ListRow lead={lead('settings')} title="Settings" sub="Notifications, sounds, language" chevron href={`/biz/${params.id}/settings`} />
        <ListRow lead={lead('message')} title="Help" sub="Chat with the ETA team" chevron href="mailto:hello@etajamaica.com?subject=Business%20help" />
      </List>
      {switching && <SwitchSheet onClose={() => setSwitching(false)} current={biz.id} />}
    </div>
  )
}
