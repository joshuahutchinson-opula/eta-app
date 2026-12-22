// POST — sign out this phone: its session stops working at once (other
// phones stay signed in). Tokens from before sessions existed bump
// tokenVersion instead. The app clears its own storage (lib/auth-client.ts).
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireUser } from '@/lib/auth-server'
import { revokeSession } from '@/lib/sessions'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  const auth = await requireUser(request)
  // Already signed out or expired: nothing to revoke.
  if (!auth.ok) return NextResponse.json({ ok: true })
  try {
    if (auth.user.sessionId) await revokeSession(auth.user.id, auth.user.sessionId)
    else await prisma.user.update({ where: { id: auth.user.id }, data: { tokenVersion: { increment: 1 } } })
    await prisma.alertSubscription.updateMany({ where: { userId: auth.user.id }, data: { userId: null } })
    return NextResponse.json({ ok: true })
  } catch (error) {
    console.error('Logout failed:', error)
    return NextResponse.json({ error: 'Something went wrong — try again' }, { status: 500 })
  }
}
