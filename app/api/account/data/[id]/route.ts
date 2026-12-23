// GET — download a data export (only its owner, within 30 days).
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireUser } from '@/lib/auth-server'

export const dynamic = 'force-dynamic'

export async function GET(request: Request, { params }: { params: { id: string } }) {
  const auth = await requireUser(request)
  if (!auth.ok) return auth.response
  const row = await prisma.dataExport.findUnique({ where: { id: params.id } })
  if (!row || row.userId !== auth.user.id || Date.now() - row.requestedAt.getTime() > 30 * 86_400_000) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  return new NextResponse(JSON.stringify(row.data, null, 2), {
    headers: { 'Content-Type': 'application/json', 'Content-Disposition': `attachment; filename="eta-data-${row.requestedAt.toISOString().slice(0, 10)}.json"` },
  })
}
