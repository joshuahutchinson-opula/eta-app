// POST { phone, code } — verifies the phone. One account per number.
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireUser, publicUser } from '@/lib/auth-server'
import { confirmPhone, PhoneError } from '@/lib/phone-verify'
import { contactChangedEmail, send } from '@/lib/email'
import { parseBody, z } from '@/lib/validate'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  const auth = await requireUser(request)
  if (!auth.ok) return auth.response
  const parsed = await parseBody(request, z.object({ phone: z.string().trim().min(5).max(24), code: z.string().trim().min(4).max(10) }))
  if (!parsed.ok) return parsed.response
  const before = await prisma.user.findUnique({ where: { id: auth.user.id }, select: { phone: true, phoneVerifiedAt: true } })
  try {
    const phone = await confirmPhone(auth.user.id, parsed.data.phone, parsed.data.code)
    if (before?.phoneVerifiedAt && before.phone && before.phone !== phone) {
      await send(contactChangedEmail(auth.user.email, 'phone', `•••${phone.slice(-4)}`))
    }
    const user = await prisma.user.findUnique({ where: { id: auth.user.id } })
    return NextResponse.json({ user: user ? publicUser(user) : null })
  } catch (e) {
    if (e instanceof PhoneError) return NextResponse.json({ error: e.message, code: e.code }, { status: e.code === 'TAKEN' ? 409 : e.code === 'UNAVAILABLE' ? 503 : 400 })
    throw e
  }
}
