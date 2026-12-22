// POST { dateOfBirth: "YYYY-MM-DD" } — the one-time age check before 18+
// places and events (Spec 6). Under 18: they stay hidden.
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireUser } from '@/lib/auth-server'
import { adultAccess } from '@/lib/id-verify'
import { dateOnly, parseBody, z } from '@/lib/validate'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  const auth = await requireUser(request)
  if (!auth.ok) return auth.response
  const parsed = await parseBody(request, z.object({ dateOfBirth: dateOnly }))
  if (!parsed.ok) return parsed.response
  const u = await prisma.user.findUnique({ where: { id: auth.user.id }, select: { dateOfBirth: true, idVerifiedAt: true } })
  // Set once: a verified ID's date of birth, or the first one given, wins.
  if (u?.idVerifiedAt || (u?.dateOfBirth && u.dateOfBirth !== parsed.data.dateOfBirth)) {
    return NextResponse.json({ error: 'Your date of birth is already set — contact ETA to change it', code: 'DOB_SET' }, { status: 409 })
  }
  const user = await prisma.user.update({ where: { id: auth.user.id }, data: { dateOfBirth: parsed.data.dateOfBirth, ageConfirmedAt: new Date() }, select: { dateOfBirth: true, ageConfirmedAt: true, idVerifiedAt: true } })
  return NextResponse.json({ access: adultAccess(user) })
}
