// POST — Download my data: builds the file and emails a link to it.
import { NextResponse } from 'next/server'
import { requireUser } from '@/lib/auth-server'
import { requestDataExport } from '@/lib/account'
import { rateLimit } from '@/lib/rate-limit'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  const auth = await requireUser(request)
  if (!auth.ok) return auth.response
  const limited = rateLimit('dataExport', auth.user.id)
  if (limited) return limited
  return NextResponse.json(await requestDataExport(auth.user.id))
}
