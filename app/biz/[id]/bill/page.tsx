'use client'

// Make a bill (redesign "Bill"): pick from the menu or type an amount, then
// show one bill QR. The table splits it on their own phones (Spec 4), so
// staff never do maths at the table. Behind PAYMENTS_LIVE like Get paid.
import { useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { errorText } from '@/lib/errors'
import { currentRate, useCurrency } from '@/lib/currency'
import Icon from '@/lib/icons'
import { Button, Card, EmptyState, Field, IconButton, List, ListRow, PaymentsSoon, Segmented, Skeleton, ToggleRow } from '@/components/ui'
import { apiJson, PageHead, useBiz, useMoney } from '../../biz-ui'

interface Item { id: string; name: string; price: number | null; section: string | null }

export default function MakeBill({ params }: { params: { id: string } }) {
  const router = useRouter()
  const { biz, can } = useBiz()
  const money = useMoney()
  const { currency } = useCurrency()
  const [mode, setMode] = useState<'menu' | 'amount'>('menu')
  const [items, setItems] = useState<Item[] | null>(null)
  const [qty, setQty] = useState<Record<string, number>>({})
  const [amount, setAmount] = useState('')
  const [service, setService] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [live, setLive] = useState<boolean | null>(null)

  useEffect(() => {
    apiJson<{ items: Array<Item & { available: boolean }> }>(`/api/biz/${params.id}/menu`).then(v => {
      const list = v.items.filter(i => i.price !== null && i.available)
      setItems(list)
      if (!list.length) setMode('amount')
    }).catch(() => { setItems([]); setMode('amount') })
    apiJson<{ paymentsLive: boolean }>(`/api/biz/${params.id}/today`).then(t => setLive(t.paymentsLive)).catch(() => setLive(true))
  }, [params.id])

  const subtotalCents = useMemo(() => {
    if (mode === 'amount') { const typed = parseFloat(amount) || 0; return Math.round((currency === 'JMD' ? typed / currentRate() : typed) * 100) }
    return (items ?? []).reduce((n, i) => n + Math.round((i.price ?? 0) * 100) * (qty[i.id] ?? 0), 0)
  }, [mode, amount, items, qty, currency])
  const count = Object.values(qty).reduce((n, q) => n + q, 0)
  const serviceCents = service ? Math.round(subtotalCents * 0.1) : 0
  const total = subtotalCents + serviceCents

  const make = async () => {
    setBusy(true); setError(null)
    try {
      const body = mode === 'menu'
        ? { items: Object.entries(qty).filter(([, q]) => q > 0).map(([menuItemId, q]) => ({ menuItemId, qty: q })), ...(serviceCents ? { serviceCents } : {}) }
        : { amountCents: total }
      const r = await apiJson<{ bill: { id: string; amountCents: number } }>(`/api/biz/${params.id}/bills`, { body })
      router.push(`/biz/${params.id}/qr?bill=${r.bill.id}&amount=${r.bill.amountCents}`)
    } catch (e) { setError(errorText(e, 'en')); setBusy(false) }
  }

  if (biz && !can('take_payments')) return <EmptyState icon="lock" title="Your role can’t make bills" text="Ask the owner for access." />
  if (live === false || (biz && biz.state !== 'LIVE')) return <div className="ui-stack"><PageHead back={`/biz/${params.id}`} title="Make a bill" /><Card lift><PaymentsSoon what="Making a bill" /></Card></div>

  return (
    <div className="ui-stack" style={{ maxWidth: 720 }}>
      <PageHead back={`/biz/${params.id}`} title="Make a bill" />
      <Segmented label="How to make the bill" size="lg" value={mode} onChange={setMode} options={[{ value: 'menu', label: 'From the menu' }, { value: 'amount', label: 'Type an amount' }]} />

      {mode === 'menu' ? (
        items === null ? <Skeleton h={240} r={16} /> : items.length === 0 ? (
          <Card line><EmptyState compact icon="list" title="No menu with prices yet" text="Add your menu in Listing, or type an amount." action={<Button size="md" variant="quiet" onClick={() => setMode('amount')}>Type an amount</Button>} /></Card>
        ) : (
          <List line>
            {items.map(i => (
              <ListRow key={i.id} title={i.name} sub={money(Math.round((i.price ?? 0) * 100))}
                trail={<span className="biz-stepper">
                  <IconButton icon="minus" label={`One less ${i.name}`} size="sm" disabled={!qty[i.id]} onClick={() => setQty(q => ({ ...q, [i.id]: Math.max(0, (q[i.id] ?? 0) - 1) }))} />
                  <b className="ui-num" aria-live="polite">{qty[i.id] ?? 0}</b>
                  <IconButton icon="plus" label={`One more ${i.name}`} size="sm" onClick={() => setQty(q => ({ ...q, [i.id]: (q[i.id] ?? 0) + 1 }))} />
                </span>} />
            ))}
          </List>
        )
      ) : (
        <Field label={`Amount in ${currency === 'JMD' ? 'J$' : 'US$'}`} inputMode="decimal" autoFocus value={amount} onChange={e => setAmount(e.target.value.replace(/[^0-9.]/g, ''))} placeholder="0" hint={currency === 'JMD' ? `Charged in US$ at today’s rate (US$1 ≈ J$${Math.round(currentRate())}). Each guest sees it in their own currency.` : 'Each guest sees it in their own currency.'} style={{ fontSize: 28, height: 64, fontWeight: 800 }} />
      )}

      <List line><ToggleRow title="Add 10% service" checked={service} onChange={setService} /></List>

      <Card pad line className="ui-stack tight">
        {mode === 'menu' && <div className="ui-between ui-sub"><span>{count} {count === 1 ? 'item' : 'items'}</span><span>{money(subtotalCents)}</span></div>}
        {service && <div className="ui-between ui-sub"><span>Service 10%</span><span>{money(serviceCents)}</span></div>}
        <div className="ui-between"><span className="ui-t3">Total</span><span className="ui-num" style={{ fontSize: 28 }}>{money(total)}</span></div>
        <p className="ui-small">The table can split it by what each person had.</p>
      </Card>
      {error && <p role="alert" className="ui-field-error">{error}</p>}
      <Button block size="xl" icon={<Icon name="qr" size={20} />} disabled={!total || busy} loading={busy} onClick={make}>Show bill QR</Button>
    </div>
  )
}
