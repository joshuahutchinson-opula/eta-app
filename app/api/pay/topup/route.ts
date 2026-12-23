// POST { code, amountCents, tipCents?, currency?, requestKey } — "Top up $X
// and pay" (Spec 1): the wallet is short at the counter, so the app tops up
// exactly the shortfall by card and the payment completes as soon as WiPay
// confirms the top-up. The pay code is checked now (it expires in 60 s); the
// payment is remembered on the top-up. Behind PAYMENTS_LIVE.
import { NextResponse } from 'next/server'
import { requireUser } from '@/lib/auth-server'
import { comingSoon, paymentsLive } from '@/lib/flags'
import { parseBody, z } from '@/lib/validate'
import { readPayCode, scanPayCode } from '@/lib/biz-pay'
import { shortfallCents, startTopUp } from '@/lib/wallet'
import { walletFail } from '@/lib/wallet-route'
import { convert } from '@/lib/money'
import { getUsdToJmd } from '@/lib/exchange-rate'

export const dynamic = 'force-dynamic'

const schema = z.object({
  code: z.string().min(20).max(2000),
  amountCents: z.number().int().positive().max(100_000_000).optional(),
  tipCents: z.number().int().min(0).max(100_000_000).default(0),
  currency: z.enum(['USD', 'JMD']).default('USD'),
  requestKey: z.string().trim().min(8).max(80),
})

export async function POST(request: Request) {
  const auth = await requireUser(request, { phone: true, notPaused: true, message: 'Log in to pay' })
  if (!auth.ok) return auth.response
  if (!paymentsLive()) return comingSoon()
  const parsed = await parseBody(request, schema)
  if (!parsed.ok) return parsed.response
  const d = parsed.data
  try {
    const claims = readPayCode(d.code)
    const scan = await scanPayCode(d.code)
    const rate = d.currency === 'JMD' ? (await getUsdToJmd()).rateMicro : null
    const usd = (c: number) => (rate ? convert(c, 'JMD', 'USD', rate) : c)
    const amountUsd = scan.bill ? scan.bill.amountCents : usd(d.amountCents ?? 0)
    const total = amountUsd + usd(d.tipCents)
    const short = await shortfallCents(auth.user.id, total)
    if (short <= 0) return NextResponse.json({ error: 'Your wallet covers this. Pay straight away.', code: 'NOT_SHORT' }, { status: 409 })
    const topUp = await startTopUp(auth.user.id, {
      amountCents: short,
      requestKey: `pay:${d.requestKey}`,
      exact: true,
      intent: { kind: 'vendor', vendorId: scan.vendor.id, staffId: claims.s, billId: scan.bill?.id ?? null, amountCents: d.amountCents ?? 0, tipCents: d.tipCents, currency: d.currency, requestKey: d.requestKey },
    })
    return NextResponse.json({ ...topUp, shortfallCents: short, vendor: scan.vendor }, { status: 201 })
  } catch (e) {
    return walletFail(e)
  }
}
