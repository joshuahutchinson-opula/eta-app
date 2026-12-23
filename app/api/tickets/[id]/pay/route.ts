// POST { promoCode? } — pay for a held ticket from the ETA Wallet: the
// ticket price minus any promo code, nothing added. Short of money: 402,
// top up and try again before the hold runs out.
import { NextResponse } from 'next/server'
import { requireUser } from '@/lib/auth-server'
import { payTicket } from '@/lib/event-tickets'
import { ticketFail } from '@/lib/ticket-route'
import { sendReceipt } from '@/lib/booking-notify'
import { prisma } from '@/lib/prisma'
import { parseBody, z } from '@/lib/validate'

export const dynamic = 'force-dynamic'

export async function POST(request: Request, { params }: { params: { id: string } }) {
  const auth = await requireUser(request, { verified: true, phone: true, notPaused: true })
  if (!auth.ok) return auth.response
  const parsed = await parseBody(request, z.object({ promoCode: z.string().trim().max(40).optional() }))
  if (!parsed.ok) return parsed.response
  try {
    const t = await payTicket(auth.user.id, params.id, parsed.data)
    if (t.transactionId) await sendReceipt(t.transactionId).catch(() => {})
    const me = await prisma.user.findUnique({ where: { id: auth.user.id }, select: { walletBalance: true } })
    return NextResponse.json({ ticketId: t.id, status: t.status, paidCents: t.paidCents, discountCents: t.discountCents, walletBalance: me?.walletBalance ?? null })
  } catch (error) {
    return ticketFail(error)
  }
}
