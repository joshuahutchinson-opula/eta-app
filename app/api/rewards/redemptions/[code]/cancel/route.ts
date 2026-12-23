// POST /api/rewards/redemptions/ETA-XXXX/cancel — the customer cancels an
// unused voucher; its points go straight back, once (Spec 1).
import { NextResponse } from 'next/server'
import { requireUser } from '@/lib/auth-server'
import { cancelVoucher, VoucherError } from '@/lib/vouchers'

export const dynamic = 'force-dynamic'

export async function POST(request: Request, { params }: { params: { code: string } }) {
  const auth = await requireUser(request)
  if (!auth.ok) return auth.response
  try {
    return NextResponse.json(await cancelVoucher(auth.user.id, params.code))
  } catch (error) {
    if (error instanceof VoucherError) return NextResponse.json({ error: error.message, code: error.code }, { status: error.status })
    console.error('Error cancelling voucher:', error)
    return NextResponse.json({ error: 'Something went wrong — try again' }, { status: 500 })
  }
}
