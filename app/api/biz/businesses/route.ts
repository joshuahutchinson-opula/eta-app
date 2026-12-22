// GET — the businesses the signed-in person works at, with their role and
// what it lets them do. Admins also get { admin: true } for the ETA side.
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireUser } from '@/lib/auth-server'
import { bizView } from '@/lib/biz'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const auth = await requireUser(request)
  if (!auth.ok) return auth.response
  const rows = await prisma.businessMember.findMany({ where: { userId: auth.user.id, removedAt: null }, include: { vendor: true }, orderBy: { createdAt: 'asc' } })
  return NextResponse.json({ admin: auth.user.role === 'ADMIN', businesses: rows.map(m => bizView(m.vendor, m)) })
}
