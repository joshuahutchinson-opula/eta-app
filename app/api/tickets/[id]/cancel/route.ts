// GET — can I get a refund now, and why (the event's rule, a big change, a
// cancelled event). POST — get it: in full, to the wallet, at once, with
// the points taken back. Otherwise Sell back may be on.
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireUser } from '@/lib/auth-server'
import { refundable, requestRefund } from '@/lib/event-tickets'
import { ticketFail } from '@/lib/ticket-route'

export const dynamic = 'force-dynamic'

export async function GET(request: Request, { params }: { params: { id: string } }) {
  const auth = await requireUser(request)
  if (!auth.ok) return auth.response
  const t = await prisma.ticket.findUnique({ where: { id: params.id } })
  if (!t || t.userId !== auth.user.id) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const r = await refundable(t)
  return NextResponse.json({ ...r, refundCents: r.ok ? t.paidCents : 0 })
}

export async function POST(request: Request, { params }: { params: { id: string } }) {
  const auth = await requireUser(request)
  if (!auth.ok) return auth.response
  try {
    const cents = await requestRefund(auth.user.id, params.id)
    const me = await prisma.user.findUnique({ where: { id: auth.user.id }, select: { walletBalance: true } })
    return NextResponse.json({ refundCents: cents, refund: cents / 100, walletBalance: me?.walletBalance ?? null })
  } catch (error) {
    return ticketFail(error)
  }
}
