// GET ?target= — the admin action log, newest first (who, what, why).
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireAdminUser } from '@/lib/admin-route'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const auth = await requireAdminUser(request)
  if (!auth.ok) return auth.response
  const target = new URL(request.url).searchParams.get('target')
  const rows = await prisma.adminAction.findMany({ where: target ? { targetId: target } : {}, orderBy: { createdAt: 'desc' }, take: 200 })
  return NextResponse.json({ log: rows })
}
