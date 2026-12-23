// GET  /api/bookings/:id/share — the split: who's in, each share, paid or not.
// POST /api/bookings/:id/share — pay my share from my own wallet (Spec 4).
import { NextResponse } from 'next/server'
import { requireUser } from '@/lib/auth-server'
import { payShare, sharesView, SplitError } from '@/lib/splits'

export const dynamic = 'force-dynamic'

export async function GET(request: Request, { params }: { params: { id: string } }) {
  const auth = await requireUser(request)
  if (!auth.ok) return auth.response
  const view = await sharesView(params.id, auth.user.id)
  if (!view) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  return NextResponse.json(view)
}

export async function POST(request: Request, { params }: { params: { id: string } }) {
  const auth = await requireUser(request, { phone: true })
  if (!auth.ok) return auth.response
  try {
    await payShare(auth.user.id, params.id)
    return NextResponse.json(await sharesView(params.id, auth.user.id))
  } catch (e) {
    if (e instanceof SplitError) return NextResponse.json({ error: e.message, code: e.code, ...e.extra }, { status: e.status })
    throw e
  }
}
