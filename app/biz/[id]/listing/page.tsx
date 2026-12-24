'use client'

// Listing (Spec 7, redesign "Listing" and "Web · Listing editor"): what
// guests see. Phone: the cover, page strength and one row per part, each
// opening its editor. Web: the editor cards beside a live guest preview,
// saved with Save changes. Name and location changes wait for ETA once
// approved; the checklist shows what's left before going live.
import { useCallback, useEffect, useMemo, useState } from 'react'
import { errorText } from '@/lib/errors'
import Icon from '@/lib/icons'
import { Banner, Button, Card, CardHeader, ErrorBox, List, ListRow, Meter, NoAccess, Segmented, Sheet, Skeleton, StatusTag } from '@/components/ui'
import { apiJson, useBiz, PageHead } from '../../biz-ui'
import type { Business } from '../../biz-client'
import {
  AboutEditor, DishEditor, GuestPreview, HoursEditor, LabelsEditor, MenuEditor, PhotosEditor, draftOf, labelText, stateTag, strength,
  type Deal, type Dish, type Draft, type MenuItem,
} from '../../listing-lib'

const CHECK_TEXT: Record<string, string> = { photos: 'Add photos', labels: 'Pick your labels', menu_or_prices: 'Add your menu or a price range', hours: 'Set opening hours', owner_id: 'Owner verifies their ID (ETA app → Settings → Privacy)', bank_details: 'Add bank details and TRN', agreement: 'Accept the vendor agreement', licence: 'Upload your licence for ETA to check' }
type Part = 'photos' | 'about' | 'labels' | 'hours' | 'menu' | null

export default function ListingScreen({ params }: { params: { id: string } }) {
  const { biz, can, reload } = useBiz()
  const [d, setD] = useState<Draft | null>(null)
  const [menu, setMenu] = useState<MenuItem[] | null>(null)
  const [deals, setDeals] = useState<Deal[]>([])
  const [dish, setDish] = useState<Dish | null>(null)
  const [check, setCheck] = useState<{ forApproval: string[]; toGoLive: string[] } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [savedAt, setSavedAt] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [part, setPart] = useState<Part>(null)
  const [dishOpen, setDishOpen] = useState(false)
  const [tab, setTab] = useState<'listing' | 'hours'>('listing')
  const [, tick] = useState(0)

  const load = useCallback(async () => {
    setError(null)
    const [m, c, dl] = await Promise.all([
      apiJson<{ items: MenuItem[] }>(`/api/biz/${params.id}/menu`),
      apiJson<{ forApproval: string[]; toGoLive: string[] }>(`/api/biz/${params.id}/checklist`),
      apiJson<{ deals: Deal[] }>(`/api/biz/${params.id}/deals`).catch(() => ({ deals: [] as Deal[] })),
    ])
    setMenu(m.items); setCheck(c); setDeals(dl.deals)
  }, [params.id])

  useEffect(() => { if (biz && !d) { setD(draftOf(biz)); setDish(biz.dishOfDay ?? null) } }, [biz, d])
  useEffect(() => { if (biz && can('edit_listing')) load().catch(e => setError(errorText(e, 'en'))) }, [biz, can, load])
  useEffect(() => { const t = setInterval(() => tick(n => n + 1), 30000); return () => clearInterval(t) }, [])

  const dirty = useMemo(() => !!biz && !!d && JSON.stringify(d) !== JSON.stringify(draftOf(biz)), [biz, d])
  // Leaving with unsaved changes asks first.
  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  if (!biz) return null
  if (!can('edit_listing')) return <NoAccess />
  if (!d) return <Skeleton h={300} r={16} />

  const set = (p: Partial<Draft>) => setD(x => (x ? { ...x, ...p } : x))
  const save = async () => {
    if (!dirty) return
    const base = draftOf(biz)
    const patch = Object.fromEntries(Object.entries(d).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(base[k as keyof Draft])))
    if ('phone' in patch && !patch.phone) delete patch.phone
    setBusy(true); setMsg(null)
    try {
      const r = await apiJson<{ business: Business; waitingForEta: string[] }>(`/api/biz/${params.id}`, { method: 'PATCH', body: patch })
      await reload()
      setD(draftOf({ ...biz, ...r.business }))
      setSavedAt(Date.now())
      setMsg(r.waitingForEta.length ? `ETA checks the new ${r.waitingForEta.join(' and ')} before guests see it.` : null)
      setCheck(await apiJson(`/api/biz/${params.id}/checklist`))
      setPart(null)
    } catch (e) { setMsg(errorText(e, 'en')) } finally { setBusy(false) }
  }

  const live = deals.find(x => x.live) ?? null
  const strong = strength({ ...biz, ...d, dishOfDay: dish }, menu ?? [])
  const tag = stateTag(biz.state)
  const todo = [...(check?.forApproval ?? []), ...(check?.toGoLive ?? [])]
  const pendingName = biz.state !== 'APPLIED' && biz.state !== 'DECLINED'
  const savedText = savedAt ? `Saved ${Math.max(0, Math.round((Date.now() - savedAt) / 60000)) || 'just now'}${Date.now() - savedAt >= 60000 ? ' min ago' : ''} · changes show to guests at once` : 'Changes show to guests at once'
  const guestHref = `/vendor/${params.id}`
  const todoCard = biz.state !== 'LIVE' && todo.length > 0 && (
    <Banner tone="gold" icon="flag">
      <b>Before you go live</b>
      <ul style={{ margin: '6px 0 0 18px', padding: 0, lineHeight: 1.6 }}>{todo.map(t => <li key={t}>{CHECK_TEXT[t] ?? t}</li>)}</ul>
    </Banner>
  )
  const saveBar = (
    <div className="ui-stack" style={{ gap: 8 }}>
      {msg && <p role="status" className="ui-sub">{msg}</p>}
      <div className="ui-hstack">
        <Button className="ui-grow" loading={busy} disabled={!dirty} onClick={() => void save()}>Save changes</Button>
        <Button variant="outline" href={guestHref}>Open as guest</Button>
      </div>
      <span className="ui-small">{dirty ? 'You have changes that aren’t saved yet' : savedText}</span>
    </div>
  )

  return (
    <div className="ui-stack" style={{ gap: 18 }}>
      {error && <ErrorBox text={error} onRetry={() => load().catch(e => setError(errorText(e, 'en')))} />}

      {/* Phone */}
      <div className="ui-phone-only ui-stack" style={{ gap: 14 }}>
        <div className="ui-between"><h1 className="ui-t1">Your listing</h1><Button variant="outline" size="md" href={guestHref}>Preview</Button></div>
        {todoCard}
        <Card>
          {d.images[0] ? <img src={d.images[0]} alt="" className="biz-cover" /> : <div className="biz-cover biz-preview-ph">Cover photo</div>}
          <div className="ui-card pad" style={{ background: 'transparent' }}>
            <div className="ui-between"><span className="ui-t2">{d.name}</span><StatusTag tone={tag.tone}>{tag.text}</StatusTag></div>
            <span className="ui-small">{[d.labels.slice(0, 2).map(labelText).join(' · '), biz.neighborhood].filter(Boolean).join(' · ')}</span>
          </div>
        </Card>
        <Card pad>
          <div className="ui-between"><span className="ui-t3">Page strength</span><span className="ui-t3 ui-num">{strong.pct}%</span></div>
          <Meter value={strong.pct} max={100} label="Page strength" />
          <span className="ui-small">{strong.next ? `${strong.next} to reach ${strong.nextPct}%.` : 'Your page has everything guests look for.'}</span>
        </Card>
        <List>
          <ListRow title="Photos and videos" sub={`${d.images.length} ${d.images.length === 1 ? 'photo' : 'photos'} · ${(biz.videos ?? []).length} ${(biz.videos ?? []).length === 1 ? 'video' : 'videos'}`} trail={<Good ok={d.images.length >= 3} />} chevron onClick={() => setPart('photos')} />
          <ListRow title="About and labels" sub={d.labels.map(labelText).slice(0, 3).join(', ') || 'No labels yet'} trail={<Good ok={d.labels.length >= 2 && d.description.length >= 40} />} chevron onClick={() => setPart('about')} />
          <ListRow title="Opening hours" sub={d.hours && Object.values(d.hours).some(x => x.length) ? `${Object.values(d.hours).filter(x => x.length).length} days open` : 'Not set'} trail={<Good ok={!!d.hours && Object.values(d.hours).some(x => x.length)} />} chevron onClick={() => setPart('hours')} />
          <ListRow title="Menu and prices" sub={menu ? `${menu.length} ${menu.length === 1 ? 'item' : 'items'}` : '…'} trail={<Good ok={!!menu?.length} />} chevron onClick={() => setPart('menu')} />
          <ListRow title="Dish of the Day" sub={dish?.name ?? 'Shows first in Market today'} trail={<Good ok={!!dish?.name} />} chevron onClick={() => setDishOpen(true)} />
          <ListRow title="Bookings settings" sub={d.acceptsReservations ? 'Times, places, payment' : 'Not taking bookings'} chevron href={`/biz/${params.id}/availability`} />
        </List>
        <Card pad href={`/biz/${params.id}/deals`}>
          <div className="ui-hstack"><span className="ui-grow"><span className="ui-t3" style={{ display: 'block' }}>Deals and rewards</span><span className="ui-small">{deals.filter(x => x.live).length} {deals.filter(x => x.live).length === 1 ? 'deal' : 'deals'} live</span></span><Icon name="chevronRight" size={16} /></div>
        </Card>
        {dirty && <div style={{ position: 'sticky', bottom: 12 }}>{saveBar}</div>}
      </div>

      {/* Web */}
      <div className="ui-wide-only ui-stack" style={{ gap: 18 }}>
        <PageHead eyebrow="Listing" title={`How guests see ${d.name}`} actions={
          <Segmented label="Part" value={tab} onChange={v => setTab(v)} options={[{ value: 'listing', label: 'Listing' }, { value: 'hours', label: 'Hours' }]} />
        } />
        {todoCard}
        <div className="biz-cols c-side biz-listing">
          <div className="ui-stack" style={{ gap: 16 }}>
            {tab === 'hours'
              ? <Card lift pad><CardHeader title="Opening hours" sub="Jamaica time. Guests see Open now or when you open next." /><HoursEditor hours={d.hours} onChange={hours => set({ hours })} /></Card>
              : <>
                  <Card lift pad><CardHeader title="Photos" sub="Move to reorder · first is the cover" /><PhotosEditor images={d.images} onChange={images => set({ images })} /></Card>
                  <Card lift pad><CardHeader title="About" /><AboutEditor d={d} set={set} pending={pendingName} /></Card>
                  <Card lift pad><CardHeader title="Labels" /><LabelsEditor labels={d.labels} onChange={labels => set({ labels })} /></Card>
                  <Card lift pad><CardHeader title={`Menu · ${menu?.length ?? 0} ${menu?.length === 1 ? 'item' : 'items'}`} sub="Saves as you go" />{menu ? <MenuEditor vendorId={params.id} items={menu} setItems={setMenu} /> : <Skeleton h={120} />}</Card>
                  <Card lift pad>
                    <div className="ui-hstack" style={{ gap: 14 }}>
                      {dish?.imageUrl ? <img src={dish.imageUrl} alt="" className="biz-thumb lg" /> : <span className="biz-thumb lg" aria-hidden="true" />}
                      <span className="ui-grow"><span className="ui-eyebrow">Dish of the Day</span><b style={{ display: 'block' }}>{dish?.name ? `${dish.name}${dish.note ? ` · ${dish.note}` : ''}` : 'No dish today'}</b><span className="ui-small">Shows on Market for guests nearby, today</span></span>
                      <Button size="sm" variant={dish?.name ? 'quiet' : 'main'} onClick={() => setDishOpen(true)}>{dish?.name ? 'Change' : 'Add'}</Button>
                    </div>
                  </Card>
                  <Card lift pad href={`/biz/${params.id}/deals`}>
                    <div className="ui-hstack"><span className="ui-grow"><b style={{ display: 'block' }}>Deals and rewards</b><span className="ui-small">{live ? `Live: ${live.deal}` : 'No deal live'}</span></span><Icon name="chevronRight" size={16} /></div>
                  </Card>
                </>}
          </div>
          <aside className="ui-stack" style={{ position: 'sticky', top: 16, alignSelf: 'start', gap: 14 }}>
            <GuestPreview b={biz} d={d} deal={live} items={menu ?? []} />
            {saveBar}
          </aside>
        </div>
      </div>

      {/* Phone editors */}
      <Sheet open={part !== null && part !== 'menu'} onClose={() => { setPart(null); setD(draftOf(biz)) }}
        title={part === 'photos' ? 'Photos' : part === 'hours' ? 'Opening hours' : 'About and labels'}
        footer={<Button block loading={busy} disabled={!dirty} onClick={() => void save()}>Save changes</Button>}>
        {part === 'photos' && <PhotosEditor images={d.images} onChange={images => set({ images })} />}
        {part === 'about' && <div className="ui-stack" style={{ gap: 20 }}><AboutEditor d={d} set={set} pending={pendingName} /><LabelsEditor labels={d.labels} onChange={labels => set({ labels })} /></div>}
        {part === 'hours' && <HoursEditor hours={d.hours} onChange={hours => set({ hours })} />}
        {msg && <p role="status" className="ui-sub">{msg}</p>}
      </Sheet>
      <Sheet open={part === 'menu'} onClose={() => setPart(null)} title="Menu and prices" sub="Saves as you go">
        {menu && <MenuEditor vendorId={params.id} items={menu} setItems={setMenu} />}
      </Sheet>
      <DishEditor vendorId={params.id} dish={dish} open={dishOpen} onClose={() => setDishOpen(false)} onSaved={x => { setDish(x); void reload() }} />
    </div>
  )
}

function Good({ ok }: { ok: boolean }) {
  return ok ? <StatusTag tone="ok">Good</StatusTag> : <StatusTag tone="due">Add</StatusTag>
}
