'use client'

import { useState, type ReactNode } from 'react'
import {
  Button, IconButton, Kbd, Chip, Chips, StatusTag, Card, CardHeader, List, ListRow, Avatar, Field, TextArea, Select, SearchField,
  Segmented, Toggle, ToggleRow, Sheet, Modal, StatTile, BarChart, Steps, Meter, MapFrame, HandoffCard, Skeleton, SkeletonList,
  EmptyState, ErrorBox, Banner, NoAccess, PaymentsSoon, BizSidebar, BizTabBar, GuestTopBar, GuestFooter, type BizNavBusiness,
} from '@/components/ui'

const BIZ: BizNavBusiness = { id: 'demo', name: 'Cliffside Bar', image: '/images/placeholder.jpg', status: 'Open · closes 11 pm', statusTone: 'ok', permissions: ['take_payments', 'bookings', 'door', 'edit_listing', 'refund', 'see_money', 'owner'] }
const STAFF: BizNavBusiness = { ...BIZ, status: 'Closed today', statusTone: 'bad', permissions: ['take_payments', 'bookings', 'door'] }

function Section({ title, children, note }: { title: string; children: ReactNode; note?: string }) {
  return (
    <section className="ui-stack" style={{ gap: 12 }}>
      <div><h2 className="ui-t2">{title}</h2>{note && <p className="ui-small">{note}</p>}</div>
      {children}
    </section>
  )
}

export default function UiCatalogue() {
  const [seg, setSeg] = useState<'day' | 'week' | 'month'>('week')
  const [on, setOn] = useState(true)
  const [chip, setChip] = useState('All')
  const [sheet, setSheet] = useState(false)
  const [modal, setModal] = useState(false)
  const [dark, setDark] = useState(false)

  const flipTheme = () => {
    const next = !dark
    setDark(next)
    document.documentElement.setAttribute('data-theme', next ? 'dark' : 'light')
  }

  return (
    <div className="ui" style={{ background: 'var(--bg)', minHeight: '100dvh' }}>
      <div className="gw-page" style={{ maxWidth: 1100 }}>
        <div className="ui-between">
          <div><span className="ui-eyebrow">Design system</span><h1 className="ui-display">Shared parts</h1>
            <p className="ui-sub">Every part from components/ui in every state. Tokens come from app/globals.css. Resize below 900 px to see the phone layout.</p></div>
          <Button variant="outline" size="md" icon={dark ? 'sun' : 'moon'} onClick={flipTheme}>{dark ? 'Light' : 'Dark'}</Button>
        </div>

        <Section title="Type">
          <Card pad className="ui-stack tight">
            <span className="ui-eyebrow">Eyebrow</span><span className="ui-display">Display 38</span><span className="ui-t1">Title 30</span>
            <span className="ui-t2">Heading 19</span><span className="ui-t3">Label 16</span><p className="ui-sub">Body 15, secondary ink that passes 4.5:1 on the background.</p>
            <span className="ui-small">Small 13</span><span className="ui-num" style={{ fontSize: 28 }}>J$38,500</span>
          </Card>
        </Section>

        <Section title="Button" note="One main (rum) action per screen. Gold is Get paid. 54 px tall by default; 58 for counter use.">
          <div className="ui-hstack" style={{ flexWrap: 'wrap' }}>
            <Button>Accept</Button><Button variant="gold" icon="qr" kbd="Q">Get paid</Button><Button variant="quiet">Not now</Button>
            <Button variant="outline">Other time</Button><Button variant="plain">Skip</Button><Button variant="danger">Don’t let in</Button><Button variant="dark">Open Door mode</Button>
          </div>
          <div className="ui-hstack" style={{ flexWrap: 'wrap' }}>
            <Button size="xl">Extra large</Button><Button size="md" icon="plus">Make a bill</Button><Button size="sm" kbd="A">Accept</Button>
            <Button loading>Saving</Button><Button disabled>Disabled</Button><Button href="/dev/ui" variant="outline" size="md">As a link</Button>
          </div>
          <Button block>Block button</Button>
          <div className="ui-hstack"><IconButton icon="close" label="Close" /><IconButton icon="bell" label="Notifications" dot /><IconButton icon="share" label="Share" size="sm" /><IconButton icon="back" label="Back" clear /><Kbd>/</Kbd><Kbd>↵</Kbd></div>
        </Section>

        <Section title="Chip and status tag" note="A status is always a word.">
          <Chips scroll label="Filter">{['All', 'Food', 'Drinks', 'Beach', 'Tours'].map(c => <Chip key={c} on={chip === c} onClick={() => setChip(c)} count={c === 'All' ? 48 : undefined}>{c}</Chip>)}</Chips>
          <Chips><Chip size="sm" icon="mapPin">Small with icon</Chip><Chip size="sm" on>Small on</Chip><Chip href="/dev/ui">Link chip</Chip></Chips>
          <div className="ui-hstack" style={{ flexWrap: 'wrap' }}>
            <StatusTag tone="ok">Paid</StatusTag><StatusTag tone="due">J$2,000 due</StatusTag><StatusTag tone="here">Pay here</StatusTag>
            <StatusTag tone="req">Request</StatusTag><StatusTag tone="bad">Refused</StatusTag><StatusTag tone="dark" icon="check">Let in</StatusTag>
          </div>
        </Section>

        <Section title="Card and list row">
          <div className="ui-grid c3">
            <Card pad>Plain card</Card><Card pad lift>Lifted card</Card><Card pad gold>Needs your answer</Card>
            <Card pad line>Outlined card</Card><Card pad lift href="/dev/ui">Link card (hover)</Card><Card pad="lg" lift>Large padding</Card>
          </div>
          <List lift>
            <CardHeader title="Tonight" action={<a className="ui-link" href="#">Calendar</a>} />
            <ListRow time="7:30" title="Maya R. · table for 4" sub="Request · answer in 1 h 42 m" trail={<Button size="sm" kbd="A">Accept</Button>} />
            <ListRow time="6:00" title="Dev and crew · table for 6" sub="J$2,000 deposit paid" trail={<StatusTag tone="ok">Deposit paid</StatusTag>} />
            <ListRow lead={<Avatar name="Chris Palmer" />} title="Chris P." sub="Rum punch ×2 · just now" trail={<b className="ui-num">J$4,500</b>} onClick={() => {}} />
            <ListRow lead={<Avatar name="Luca P." />} title="Selected row" sub="Opens a side panel on the web" selected chevron onClick={() => {}} />
            <ListRow title="Link row" sub="Goes somewhere" chevron href="/dev/ui" />
          </List>
        </Section>

        <Section title="Field, segmented control, toggle">
          <div className="ui-grid c2 collapse">
            <Field label="Business name" placeholder="Sunset Jerk Hut" hint="As guests will see it" />
            <Field label="Amount" defaultValue="abc" error="Type a number, like 2000" inputMode="decimal" />
            <Select label="Category" defaultValue="FOOD"><option value="FOOD">Food</option><option value="DRINKS">Drinks</option></Select>
            <TextArea label="About" placeholder="What makes it yours" />
          </div>
          <SearchField placeholder="Search bookings, guests, payments" />
          <Segmented label="Range" value={seg} onChange={setSeg} options={[{ value: 'day', label: 'Day' }, { value: 'week', label: 'Week' }, { value: 'month', label: 'Month' }]} />
          <div className="ui-hstack"><Toggle checked={on} onChange={setOn} label="Bookings on" /><Toggle checked={false} onChange={() => {}} label="Off" /><Toggle checked disabled onChange={() => {}} label="Disabled" /></div>
          <List><ToggleRow title="Take bookings" sub="Guests can ask for a table" checked={on} onChange={setOn} /><ToggleRow title="Sound for payments" checked={!on} onChange={v => setOn(!v)} /></List>
        </Section>

        <Section title="Sheet and modal" note="A sheet slides up on a phone and is a centred card from 900 px.">
          <div className="ui-hstack"><Button variant="outline" size="md" onClick={() => setSheet(true)}>Open sheet</Button><Button variant="outline" size="md" onClick={() => setModal(true)}>Open modal</Button></div>
          <Sheet open={sheet} onClose={() => setSheet(false)} title="Other time" sub="Maya R. · table for 4" footer={<Button block onClick={() => setSheet(false)}>Send 8:30 pm</Button>}>
            <Chips>{['7:00', '8:00', '8:30', '9:00'].map(t => <Chip key={t} on={t === '8:30'}>{t}</Chip>)}</Chips>
          </Sheet>
          <Modal open={modal} onClose={() => setModal(false)} title="Refund J$4,500?" footer={<div className="ui-hstack"><Button variant="quiet" onClick={() => setModal(false)}>Cancel</Button><Button onClick={() => setModal(false)}>Refund</Button></div>}>
            <p className="ui-sub">It goes back to Chris’s wallet now and comes out of what’s waiting for you.</p>
          </Modal>
        </Section>

        <Section title="Stat tile, bar chart, steps, meter">
          <div className="ui-grid c4">
            <StatTile lift label="Taken today" value="J$38,500" sub="12 payments" delta="+18%" />
            <StatTile lift label="Guests today" value="46" sub="9 first visits" delta="+6" />
            <StatTile lift label="Refunds" value="J$2,800" delta="-4%" />
            <StatTile lift label="Rating" value="★ 4.8" sub="412 reviews" />
          </div>
          <Card pad lift><BarChart label="Takings by hour" bars={[{ label: '10', value: 0 }, { label: '11', value: 4 }, { label: '12', value: 9 }, { label: '1', value: 14 }, { label: '2', value: 6 }, { label: '3', value: 3 }, { label: '4', value: 5, now: true }, { label: '5', value: 12, ghost: true }, { label: '6', value: 18, ghost: true }]} /></Card>
          <Steps total={5} at={2} /><Meter value={2340} max={5000} label="Points to Insider" />
        </Section>

        <Section title="Map frame">
          <MapFrame label="Map of Negril" height={240} tags={[{ text: 'Border Jerk · 4 min', top: 20, left: 20 }, { text: 'You', bottom: 24, right: 40 }]} />
        </Section>

        <Section title="QR hand-off card" note="Phone-only jobs on a big screen. Send to my phone needs a signed-in member.">
          <HandoffCard job="pay" path="/pay" text="Scan with your phone camera to open Scan & Pay." extra={<Button variant="quiet" size="md" href="/wallet">Top up here first</Button>} />
          <div style={{ maxWidth: 420 }}><HandoffCard job="ticket" path="/tickets" stacked title="Your live ticket is on your phone" /></div>
        </Section>

        <Section title="States" note="First time, loading, offline, error, no permission, paused or in review, payments switched off.">
          <div className="ui-grid c2 collapse">
            <Card lift><EmptyState icon="calendar" title="No bookings yet" text="Turn on bookings and guests can ask for a table." action={<Button size="md">Turn on bookings</Button>} /></Card>
            <Card lift><ErrorBox onRetry={() => {}} /></Card>
            <Card lift><NoAccess /></Card>
            <Card lift><PaymentsSoon what="Get paid" /></Card>
          </div>
          <SkeletonList rows={3} />
          <div className="ui-hstack"><Skeleton w={120} h={120} r={16} /><div className="ui-grow ui-stack tight"><Skeleton h={18} w="60%" /><Skeleton h={14} w="40%" /><Skeleton h={14} w="80%" /></div></div>
          <Banner tone="gold" icon="clock" action={<Button size="sm" variant="dark">Add photos</Button>}>In review · ETA checks new businesses within 2 days. Add photos to go live sooner.</Banner>
          <Banner tone="bad" icon="flag">Paused by ETA · call support to reopen.</Banner>
          <Banner tone="ok" icon="check">Paid · comes to you Mon 4 Jan.</Banner>
          <div className="ui-offline" style={{ position: 'static', borderRadius: 12 }}>Offline · showing today’s bookings and guest list</div>
        </Section>

        <Section title="Business sidebar and phone tab bar" note="Sidebar from 900 px; tabs below. Staff see fewer sections.">
          <div className="ui-hstack" style={{ alignItems: 'stretch', gap: 20, flexWrap: 'wrap' }}>
            <div style={{ height: 620, border: '1px solid var(--line2)', borderRadius: 16, overflow: 'hidden', display: 'flex' }} className="ui-wide-only"><div style={{ display: 'contents' }}><BizSidebarStatic business={BIZ} /></div></div>
            <div style={{ height: 620, border: '1px solid var(--line2)', borderRadius: 16, overflow: 'hidden', display: 'flex' }} className="ui-wide-only"><BizSidebarStatic business={STAFF} /></div>
            <div style={{ width: 390, maxWidth: '100%', position: 'relative', height: 80, border: '1px solid var(--line2)', borderRadius: 16, overflow: 'hidden', transform: 'translateZ(0)' }}><BizTabBar business={BIZ} active="calendar" badges={{ calendar: 2 }} /></div>
          </div>
        </Section>

        <Section title="Guest web top bar and footer" note="Shown live at the top of every guest page from 900 px. Copies here for reference.">
          <div style={{ border: '1px solid var(--line2)', borderRadius: 16, overflow: 'visible', position: 'relative', transform: 'translateZ(0)' }} className="ui-wide-only"><GuestTopBar /></div>
          <div style={{ border: '1px solid var(--line2)', borderRadius: 16, overflow: 'hidden' }} className="ui-wide-only"><GuestFooter /></div>
        </Section>
      </div>
    </div>
  )
}

function BizSidebarStatic({ business }: { business: BizNavBusiness }) {
  return <div style={{ display: 'flex', height: '100%' }}><div style={{ position: 'relative', height: '100%' }}><BizSidebar business={business} active="today" badges={{ calendar: 2 }} onSwitch={() => {}} /></div></div>
}
