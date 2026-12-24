// app/wallet/test-checkout/page.tsx — WiPay test mode's checkout (lib/wipay.ts):
// stands in for WiPay's card page in development and testing, with the
// outcomes WiPay can send back. Live mode never links here.
'use client'

import { Suspense, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { apiJson } from '@/lib/api-client'

function TestCheckout() {
  const params = useSearchParams()
  const topUpId = params.get('topUp') ?? ''
  const total = Number(params.get('total') ?? 0)
  const [busy, setBusy] = useState(false)
  const finish = async (result: 'success' | 'declined' | 'no3ds') => {
    setBusy(true)
    try {
      const r = await apiJson<{ status: string; paid?: { transactionId: string } | null; payAgain?: boolean }>('/api/wallet/topups/test-confirm', { method: 'POST', body: { topUpId, result } })
      window.location.href = r.paid ? `/receipt/${r.paid.transactionId}` : `/wallet?topup=${r.status.toLowerCase()}${r.payAgain ? '&payAgain=1' : ''}`
    } catch {
      setBusy(false)
    }
  }
  return (
    <main style={{ minHeight: '100dvh', padding: '24px 16px', background: 'var(--system-bg)' }}>
      <p style={{ fontSize: '12px', fontWeight: 700, color: 'var(--label-secondary)', textTransform: 'uppercase' }}>WiPay test mode</p>
      <h1 style={{ fontSize: '24px', fontWeight: 800, margin: '8px 0 4px' }}>Card checkout</h1>
      <p style={{ fontSize: '15px', color: 'var(--label-secondary)', marginBottom: '20px' }}>Charge ${(total / 100).toFixed(2)} to a test card.</p>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        <button className="btn btn-primary" disabled={busy} onClick={() => finish('success')}>Pay (bank confirms with 3D Secure)</button>
        <button className="btn btn-secondary" disabled={busy} onClick={() => finish('declined')}>Card declined</button>
        <button className="btn btn-secondary" disabled={busy} onClick={() => finish('no3ds')}>Skip 3D Secure</button>
      </div>
    </main>
  )
}

export default function TestCheckoutPage() {
  return <Suspense fallback={null}><TestCheckout /></Suspense>
}
