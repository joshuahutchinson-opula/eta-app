// GET ?bill= — a fresh live pay code for Show QR (anyone who can take
// payments). The screen asks again every refreshInSeconds; each code expires
// after wallet.qrValidSeconds. With PAYMENTS_LIVE off it says so.
import { NextResponse } from 'next/server'
import { requireBusiness } from '@/lib/biz'
import { issuePayCode } from '@/lib/biz-pay'
import { bizError } from '@/lib/biz-route'
import { comingSoon, paymentsLive } from '@/lib/flags'

export const dynamic = 'force-dynamic'

export async function GET(request: Request, { params }: { params: { id: string } }) {
  const a = await requireBusiness(request, params.id, 'take_payments')
  if (!a.ok) return a.response
  if (!paymentsLive()) return comingSoon()
  try {
    const billId = new URL(request.url).searchParams.get('bill')
    return NextResponse.json(await issuePayCode(params.id, a.user.id, billId))
  } catch (e) {
    return bizError(e)
  }
}
