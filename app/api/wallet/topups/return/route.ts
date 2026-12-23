// GET — where WiPay's checkout sends the customer back (Spec 1). The
// confirmation in the query is checked (a forged one is ignored) and applied
// once; the customer lands on the wallet with the result.
import { NextResponse } from 'next/server'
import { wipay } from '@/lib/wipay'
import { confirmTopUp } from '@/lib/wallet'
import { absoluteUrl } from '@/lib/site-url'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const params = Object.fromEntries(new URL(request.url).searchParams.entries())
  const c = wipay().readConfirmation(params)
  if (!c) return NextResponse.redirect(absoluteUrl('/wallet?topup=invalid'))
  const r = await confirmTopUp(c)
  const paid = r.paid ? `&paid=${encodeURIComponent(r.paid.transactionId)}` : r.payAgain ? '&payAgain=1' : ''
  return NextResponse.redirect(absoluteUrl(`/wallet?topup=${r.status.toLowerCase()}${paid}`))
}
