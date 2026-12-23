// PUT — Getting paid (Joining step 3, and changing it later). Owners only,
// after Face ID or passcode (X-Step-Up: bank_details) and an email code.
// Changing existing details holds the next payout business.bankChangePayoutHoldDays
// days and tells every owner.
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireBusiness, sealAccountNumber, tryGoLive } from '@/lib/biz'
import { requireStepUp } from '@/lib/step-up'
import { checkEmailCode, CodeError } from '@/lib/email-codes'
import { bankChangedEmail, send } from '@/lib/email'
import { settings } from '@/lib/settings'
import { notifyUser } from '@/lib/notify'
import { formatJm } from '@/lib/jm-time'
import { parseBody, z } from '@/lib/validate'

export const dynamic = 'force-dynamic'

const schema = z.object({
  accountName: z.string().trim().min(2).max(120),
  bankName: z.string().trim().min(2).max(80),
  branch: z.string().trim().max(80).optional(),
  accountNumber: z.string().trim().regex(/^[0-9 -]{5,30}$/),
  trn: z.string().trim().regex(/^\d{3}-?\d{3}-?\d{3}$/, 'TRN is 9 digits'),
  registrationNo: z.string().trim().max(40).optional(),
  emailCode: z.string().trim().regex(/^\d{6}$/),
})

export async function PUT(request: Request, { params }: { params: { id: string } }) {
  const a = await requireBusiness(request, params.id, 'owner')
  if (!a.ok) return a.response
  const step = requireStepUp(request, a.user.id, 'bank_details')
  if (step) return step
  const parsed = await parseBody(request, schema)
  if (!parsed.ok) return parsed.response
  const d = parsed.data
  try {
    await checkEmailCode(a.user.email, 'STEP_UP', d.emailCode)
  } catch (e) {
    if (e instanceof CodeError) return NextResponse.json({ error: e.message, code: e.code }, { status: 400 })
    throw e
  }
  const before = await prisma.vendor.findUniqueOrThrow({ where: { id: params.id }, select: { bankAccountRef: true, name: true } })
  const digits = d.accountNumber.replace(/\D/g, '')
  const changing = Boolean(before.bankAccountRef)
  const now = new Date()
  const holdDays = (await settings('business')).bankChangePayoutHoldDays
  const holdUntil = changing ? new Date(now.getTime() + holdDays * 86_400_000) : null
  await prisma.vendor.update({
    where: { id: params.id },
    data: {
      bankAccountName: d.accountName, bankName: d.bankName, bankBranch: d.branch ?? null, bankAccountRef: sealAccountNumber(digits), bankAccountLast4: digits.slice(-4),
      trn: d.trn.replace(/\D/g, ''), registrationNo: d.registrationNo || null,
      ...(changing ? { bankChangedAt: now, payoutHoldUntil: holdUntil } : {}),
    },
  })
  if (changing && holdUntil) {
    const owners = await prisma.businessMember.findMany({ where: { vendorId: params.id, role: 'OWNER', removedAt: null }, select: { userId: true, user: { select: { email: true } } } })
    const until = formatJm(holdUntil, { weekday: 'long', month: 'long', day: 'numeric' })
    // SMS too once a sender is set up (build-notes): Twilio Verify can't send free text. Until then: email and the app.
    await Promise.all(owners.map(o => send(bankChangedEmail(o.user.email, before.name, digits.slice(-4), until))))
    await Promise.all(owners.map(o => notifyUser(o.userId, 'bookings', `bank-changed:${params.id}:${now.getTime()}:${o.userId}`, { title: 'Bank details changed', body: `Payouts now go to the account ending ${digits.slice(-4)}. The next payout is held until ${until}. Not you? Contact ETA now.`, url: `/biz/${params.id}/money` }, { whatsapp: false }).catch(() => false)))
  }
  await tryGoLive(params.id)
  return NextResponse.json({ bank: { name: d.accountName, bank: d.bankName, last4: digits.slice(-4) }, payoutHoldUntil: holdUntil })
}
