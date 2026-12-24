'use client'

// Settings (redesign "Menu → Settings", sidebar "Settings"): this phone's
// sounds and alerts and the language for everyone; for owners, getting paid
// (bank details and TRN, after Face ID or passcode plus an email code), the
// vendor agreement, the licence, and closing the business.
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { uploadPhoto } from '@/lib/api-client'
import { alertsEnabled, disableAlerts, enableAlerts, pushSupported } from '@/lib/alerts-client'
import { errorText } from '@/lib/errors'
import { LANGS, LANG_NAMES } from '@/lib/i18n'
import { useLang } from '@/lib/i18n-client'
import { useCurrency } from '@/lib/currency'
import { apiWith, confirmItsYou } from '@/lib/step-up-client'
import { Button, Card, CardHeader, Chip, Chips, Field, List, Segmented, Sheet, StatusTag, ToggleRow } from '@/components/ui'
import { apiJson, useBiz, PageHead } from '../../biz-ui'

export default function SettingsScreen({ params }: { params: { id: string } }) {
  const { biz, can, reload } = useBiz()
  const router = useRouter()
  const { lang, setLang } = useLang()
  const { currency, setCurrency } = useCurrency()
  const [sound, setSound] = useState(true)
  const [alerts, setAlerts] = useState<boolean | null>(null)
  const [agreed, setAgreed] = useState<boolean | null>(null)
  const [typed, setTyped] = useState('')
  const [bankOpen, setBankOpen] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const owner = can('owner')

  useEffect(() => {
    try { setSound(localStorage.getItem('eta_biz_sound') !== 'off') } catch { /* private mode */ }
    if (pushSupported()) alertsEnabled().then(setAlerts).catch(() => setAlerts(false))
  }, [])
  useEffect(() => { if (biz && owner) apiJson<{ accepted: boolean }>(`/api/vendor-agreement/accept?vendorId=${params.id}`).then(a => setAgreed(a.accepted)).catch(() => {}) }, [biz, owner, params.id])
  useEffect(() => { if (location.hash === '#bank' && owner) setBankOpen(true) }, [owner])

  if (!biz) return null
  const act = async (fn: () => Promise<unknown>, ok?: string) => { setMsg(null); try { await fn(); if (ok) setMsg(ok); await reload() } catch (e) { setMsg(errorText(e, 'en')) } }
  const licence = () => act(async () => {
    const input = document.createElement('input'); input.type = 'file'; input.accept = 'image/*,application/pdf'
    const file = await new Promise<File | null>(res => { input.onchange = () => res(input.files?.[0] ?? null); input.click() })
    if (file) await apiJson(`/api/biz/${params.id}/licence`, { method: 'PUT', body: { url: await uploadPhoto(file, 'licences') } })
  }, 'Licence sent. ETA checks it before approval.')
  const close = (mode: 'pause' | 'reopen' | 'remove') => act(async () => {
    const q = { pause: 'Close for a while? You’ll be hidden and take no new bookings; existing ones stay.', reopen: 'Reopen your business?', remove: 'Leave ETA for good? Future bookings and tickets are refunded in full. This can’t be undone.' }[mode]
    if (!window.confirm(q)) return
    await apiJson(`/api/biz/${params.id}/close`, { body: { mode } })
    if (mode === 'remove') router.replace('/biz')
  })
  const toggleAlerts = async (on: boolean) => {
    setMsg(null)
    try { if (on) await enableAlerts({ liveAlerts: true, dealAlerts: false }); else await disableAlerts(); setAlerts(on) }
    catch (e) { setMsg(errorText(e, 'en')) }
  }

  return (
    <div className="ui-stack" style={{ maxWidth: 720, gap: 18 }}>
      <PageHead back={`/biz/${params.id}/menu`} title="Settings" />
      {msg && <p role="status" className="ui-sub">{msg}</p>}

      <Card lift pad>
        <CardHeader title="On this phone" />
        <List line>
          <ToggleRow title="Payment sound" sub="A chime when a guest pays or a request comes in" checked={sound} onChange={v => { setSound(v); try { localStorage.setItem('eta_biz_sound', v ? 'on' : 'off') } catch { /* private */ } }} />
          {alerts !== null && <ToggleRow title="Alerts" sub="New bookings and requests, even with ETA closed" checked={alerts} onChange={v => void toggleAlerts(v)} />}
        </List>
      </Card>

      <Card lift pad>
        <CardHeader title="Language and money" />
        <div className="ui-stack">
          <Chips label="Language">{LANGS.map(l => <Chip key={l} on={lang === l} onClick={() => setLang(l)}>{LANG_NAMES[l]}</Chip>)}</Chips>
          <Segmented label="Show money in" value={currency as 'USD' | 'JMD'} onChange={c => setCurrency(c)} options={[{ value: 'JMD', label: 'J$' }, { value: 'USD', label: 'US$' }]} />
        </div>
      </Card>

      {owner && <>
        <Card lift pad>
          <div id="bank" />
          <CardHeader title="Bank and payouts" action={<Button size="sm" variant="outline" onClick={() => setBankOpen(true)}>{biz.bank ? 'Change' : 'Add'}</Button>} />
          <p className="ui-sub" style={{ margin: 0 }}>{biz.bank ? `${biz.bank.bank} · ${biz.bank.name} · account ending ${biz.bank.last4}` : 'Add your bank and TRN to be paid every Monday.'}</p>
          {biz.payoutHoldUntil && Date.parse(biz.payoutHoldUntil) > Date.now() && <p className="ui-small">New bank details: payouts wait until {new Date(biz.payoutHoldUntil).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'America/Jamaica' })} to keep them safe.</p>}
        </Card>

        <Card lift pad>
          <CardHeader title="Vendor agreement" action={agreed ? <StatusTag tone="ok">Accepted</StatusTag> : undefined} />
          {agreed === false && (
            <div className="ui-stack">
              <p className="ui-sub" style={{ margin: 0 }}>ETA keeps 5% of each payment (0% for transport). Money is paid out every Monday after 7 days. You can refund for 30 days. <Link className="ui-link" href="/vendor-agreement">Read it all</Link></p>
              <Field label="Type your full name to accept" value={typed} onChange={e => setTyped(e.target.value)} />
              <Button disabled={typed.trim().length < 2} onClick={() => void act(() => apiJson('/api/vendor-agreement/accept', { body: { vendorId: params.id, typedName: typed } }).then(() => setAgreed(true)), 'Accepted.')}>I accept</Button>
            </div>
          )}
          {agreed && <Link className="ui-link" href="/vendor-agreement">Read the agreement</Link>}
        </Card>

        {(biz.category === 'TRANSPORT' || biz.labels.includes('tour')) && (
          <Card lift pad>
            <CardHeader title="Licence" sub="Drivers and tour operators: your JUTA or TPDCo licence, checked by ETA before approval." />
            <Button variant="outline" onClick={() => void licence()}>Upload licence</Button>
          </Card>
        )}

        <Card lift pad>
          <CardHeader title="Closing" sub="Closed for a while hides you and stops new bookings. Leaving ETA refunds future bookings and tickets in full." />
          <div className="ui-hstack" style={{ flexWrap: 'wrap' }}>
            {biz.state === 'LIVE' && <Button variant="outline" onClick={() => void close('pause')}>Closed for a while</Button>}
            {biz.state === 'PAUSED' && <Button onClick={() => void close('reopen')}>Reopen</Button>}
            <Button variant="danger" onClick={() => void close('remove')}>Leave ETA</Button>
          </div>
        </Card>
        <BankSheet open={bankOpen} onClose={() => setBankOpen(false)} vendorId={params.id} onSaved={text => { setBankOpen(false); setMsg(text); void reload() }} />
      </>}
    </div>
  )
}

/** Bank details and TRN: Face ID or passcode first, then a code by email. */
function BankSheet({ open, onClose, vendorId, onSaved }: { open: boolean; onClose: () => void; vendorId: string; onSaved: (text: string) => void }) {
  const [bank, setBank] = useState({ accountName: '', bankName: '', branch: '', accountNumber: '', trn: '', registrationNo: '' })
  const [step, setStep] = useState<'form' | 'code'>('form')
  const [code, setCode] = useState('')
  const [headers, setHeaders] = useState<Record<string, string> | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => { if (open) { setStep('form'); setCode(''); setError(null) } }, [open])
  const next = async () => {
    setBusy(true); setError(null)
    try {
      const h = await confirmItsYou('bank_details')
      if (!h) return
      await apiJson('/api/auth/step-up/options', { body: { purpose: 'bank_details', preferEmail: true } })
      setHeaders(h); setStep('code')
    } catch (e) { setError(errorText(e, 'en')) } finally { setBusy(false) }
  }
  const save = async () => {
    if (!headers) return
    setBusy(true); setError(null)
    try {
      const r = await apiWith<{ payoutHoldUntil: string | null }>(`/api/biz/${vendorId}/bank`, headers, { method: 'PUT', body: { ...bank, emailCode: code.trim(), branch: bank.branch || undefined, registrationNo: bank.registrationNo || undefined } })
      onSaved(r.payoutHoldUntil ? `Saved. Your next payout waits until ${new Date(r.payoutHoldUntil).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} to keep it safe.` : 'Saved.')
    } catch (e) { setError(errorText(e, 'en')) } finally { setBusy(false) }
  }
  const ready = bank.accountName && bank.bankName && bank.accountNumber && bank.trn
  return (
    <Sheet open={open} onClose={onClose} title="Bank and TRN" sub={step === 'form' ? 'Where your Monday payouts go.' : 'We emailed you a 6-digit code.'}
      footer={step === 'form'
        ? <Button block loading={busy} disabled={!ready} onClick={() => void next()}>Continue</Button>
        : <Button block loading={busy} disabled={code.trim().length < 6} onClick={() => void save()}>Save bank details</Button>}>
      {step === 'form' ? (
        <div className="ui-stack">
          <Field label="Account name (business or owner)" value={bank.accountName} onChange={e => setBank({ ...bank, accountName: e.target.value })} />
          <div className="ui-grid c2 collapse">
            <Field label="Bank" value={bank.bankName} onChange={e => setBank({ ...bank, bankName: e.target.value })} />
            <Field label="Branch" value={bank.branch} onChange={e => setBank({ ...bank, branch: e.target.value })} />
          </div>
          <Field label="Account number" inputMode="numeric" autoComplete="off" value={bank.accountNumber} onChange={e => setBank({ ...bank, accountNumber: e.target.value })} />
          <div className="ui-grid c2 collapse">
            <Field label="TRN" inputMode="numeric" autoComplete="off" value={bank.trn} onChange={e => setBank({ ...bank, trn: e.target.value })} />
            <Field label="Business registration (if any)" value={bank.registrationNo} onChange={e => setBank({ ...bank, registrationNo: e.target.value })} />
          </div>
        </div>
      ) : (
        <Field label="Code from your email" inputMode="numeric" autoComplete="one-time-code" autoFocus value={code} onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} />
      )}
      {error && <p role="alert" className="ui-field-error">{error}</p>}
    </Sheet>
  )
}
