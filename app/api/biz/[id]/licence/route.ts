// PUT { url } — drivers and tour operators upload their licence (JUTA,
// TPDCo...). ETA checks it before approval; a new upload needs a new check.
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireBusiness } from '@/lib/biz'
import { parseBody, z } from '@/lib/validate'

export const dynamic = 'force-dynamic'

export async function PUT(request: Request, { params }: { params: { id: string } }) {
  const a = await requireBusiness(request, params.id, 'owner')
  if (!a.ok) return a.response
  const parsed = await parseBody(request, z.object({ url: z.string().url().max(500) }))
  if (!parsed.ok) return parsed.response
  await prisma.vendor.update({ where: { id: params.id }, data: { licenceUrl: parsed.data.url, licenceCheckedAt: null } })
  return NextResponse.json({ licenceUrl: parsed.data.url, checked: false })
}
