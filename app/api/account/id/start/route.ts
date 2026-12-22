// POST — start the optional ID check; returns where to send the person.
import { NextResponse } from 'next/server'
import { requireUser } from '@/lib/auth-server'
import { startIdCheck } from '@/lib/id-verify'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  const auth = await requireUser(request)
  if (!auth.ok) return auth.response
  return NextResponse.json(await startIdCheck(auth.user.id))
}
