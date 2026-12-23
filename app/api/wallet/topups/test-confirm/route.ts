// POST { topUpId, result: 'success' | 'declined' | 'no3ds' } — WiPay test
// mode only: the test checkout page's buttons. Refused outside test mode.
import { NextResponse } from 'next/server'
import { requireUser } from '@/lib/auth-server'
import { prisma } from '@/lib/prisma'
import { parseBody, z } from '@/lib/validate'
import { testConfirmation, wipay } from '@/lib/wipay'
import { confirmTopUp } from '@/lib/wallet'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  if (wipay().mode !== 'test') return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const auth = await requireUser(request)
  if (!auth.ok) return auth.response
  const parsed = await parseBody(request, z.object({ topUpId: z.string().min(1).max(64), result: z.enum(['success', 'declined', 'no3ds']) }))
  if (!parsed.ok) return parsed.response
  const t = await prisma.topUp.findUnique({ where: { id: parsed.data.topUpId } })
  if (!t || t.userId !== auth.user.id) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const conf = testConfirmation({ topUpId: t.id, wipayRef: `test-${t.id}`, status: parsed.data.result === 'declined' ? 'failed' : 'success', totalCents: t.amountCents + t.feeCents, threeDS: parsed.data.result === 'no3ds' ? 'N' : 'Y', reason: parsed.data.result === 'declined' ? 'Card declined (test)' : undefined })
  return NextResponse.json(await confirmTopUp(wipay().readConfirmation(conf)!))
}
