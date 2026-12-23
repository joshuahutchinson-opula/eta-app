// GET — one of my tickets: its QR (fixed, or live from 24 hours before),
// type, table, refund rule, and Verified 18+ with my photo when I verified my ID.
import { NextResponse } from 'next/server'
import { requireUser } from '@/lib/auth-server'
import { ticketView } from '@/lib/event-tickets'

export const dynamic = 'force-dynamic'

export async function GET(request: Request, { params }: { params: { id: string } }) {
  const auth = await requireUser(request)
  if (!auth.ok) return auth.response
  const view = await ticketView(auth.user.id, params.id)
  if (!view) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  return NextResponse.json(view)
}
