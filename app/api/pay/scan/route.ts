// POST { code } — the guest scanned a vendor's live QR: checks the code is
// real and not expired and that the business is live, and returns the real
// business name (and the bill, if the vendor made one) before anything is paid.
import { NextResponse } from 'next/server'
import { requireUser } from '@/lib/auth-server'
import { scanPayCode } from '@/lib/biz-pay'
import { bizError } from '@/lib/biz-route'
import { comingSoon, paymentsLive } from '@/lib/flags'
import { parseBody, z } from '@/lib/validate'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  const auth = await requireUser(request, { message: 'Log in to pay' })
  if (!auth.ok) return auth.response
  if (!paymentsLive()) return comingSoon()
  const parsed = await parseBody(request, z.object({ code: z.string().min(20).max(2000) }))
  if (!parsed.ok) return parsed.response
  try {
    return NextResponse.json(await scanPayCode(parsed.data.code))
  } catch (e) {
    return bizError(e)
  }
}
