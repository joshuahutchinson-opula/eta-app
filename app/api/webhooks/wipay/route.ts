// POST — WiPay's server-to-server confirmation for a top-up (form or JSON).
// Checked like the return redirect; the same confirmation any number of
// times adds the money once (Spec 1).
// WIPAY: confirm WiPay sends a callback separate from the customer's return, its format, and
// how chargeback notices arrive (until then an admin records a chargeback from the queue).
import { NextResponse } from 'next/server'
import { wipay } from '@/lib/wipay'
import { confirmTopUp } from '@/lib/wallet'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  let params: Record<string, string> = {}
  const type = request.headers.get('content-type') ?? ''
  try {
    if (type.includes('application/json')) {
      const body = await request.json() as Record<string, unknown>
      params = Object.fromEntries(Object.entries(body).map(([k, v]) => [k, String(v ?? '')]))
    } else {
      params = Object.fromEntries(Array.from((await request.formData()).entries()).map(([k, v]) => [k, String(v)]))
    }
  } catch {
    return NextResponse.json({ error: 'Bad request' }, { status: 400 })
  }
  const c = wipay().readConfirmation(params)
  if (!c) return NextResponse.json({ error: 'Not a genuine WiPay confirmation' }, { status: 400 })
  const r = await confirmTopUp(c)
  return NextResponse.json({ status: r.status })
}
