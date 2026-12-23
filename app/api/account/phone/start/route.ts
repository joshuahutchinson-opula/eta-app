// POST { phone, channel?: "sms" | "whatsapp" | "call" } — sends a 6-digit
// code. WhatsApp (then a call) once SMS has had 30 seconds. Changing a
// verified phone needs Face ID / passcode first (X-Step-Up: change_contact).
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireUser } from '@/lib/auth-server'
import { PhoneError, startPhoneCheck } from '@/lib/phone-verify'
import { requireStepUp } from '@/lib/step-up'
import { clientIp, rateLimit } from '@/lib/rate-limit'
import { parseBody, z } from '@/lib/validate'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  const auth = await requireUser(request)
  if (!auth.ok) return auth.response
  const parsed = await parseBody(request, z.object({ phone: z.string().trim().min(5).max(24), channel: z.enum(['sms', 'whatsapp', 'call']).default('sms') }))
  if (!parsed.ok) return parsed.response
  const limited = rateLimit('phoneCode', clientIp(request)) ?? rateLimit('phoneCode', auth.user.id)
  if (limited) return limited
  if (auth.user.phoneVerified) {
    const u = await prisma.user.findUnique({ where: { id: auth.user.id }, select: { phone: true } })
    if (u?.phone && !parsed.data.phone.replace(/\D/g, '').endsWith(u.phone.replace(/\D/g, ''))) {
      const step = requireStepUp(request, auth.user.id, 'change_contact')
      if (step) return step
    }
  }
  try {
    const r = await startPhoneCheck(auth.user.id, parsed.data.phone, parsed.data.channel)
    return NextResponse.json({ sent: true, ...r })
  } catch (e) {
    if (e instanceof PhoneError) return NextResponse.json({ error: e.message, code: e.code }, { status: e.code === 'TAKEN' ? 409 : e.code === 'UNAVAILABLE' ? 503 : 400 })
    console.error('Phone code failed:', e)
    return NextResponse.json({ error: 'We couldn’t send the code — try again' }, { status: 502 })
  }
}
