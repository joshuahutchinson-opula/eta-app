// GET  → what closing would do: wallet refund, bookings and tickets cancelled
//        (each with its refund), points lost, businesses to hand over first.
// POST → close it. Needs Face ID / passcode or an email code (X-Step-Up: close_account).
import { NextResponse } from 'next/server'
import { requireUser } from '@/lib/auth-server'
import { requireStepUp } from '@/lib/step-up'
import { AccountError, closeAccount, closePreview } from '@/lib/account'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const auth = await requireUser(request)
  if (!auth.ok) return auth.response
  return NextResponse.json(await closePreview(auth.user.id))
}

export async function POST(request: Request) {
  const auth = await requireUser(request)
  if (!auth.ok) return auth.response
  const step = requireStepUp(request, auth.user.id, 'close_account')
  if (step) return step
  try {
    return NextResponse.json(await closeAccount(auth.user.id))
  } catch (e) {
    if (e instanceof AccountError) return NextResponse.json({ error: e.message, code: e.code }, { status: 409 })
    throw e
  }
}
