// POST { closed } — the Closed today switch: hides the business from Near you
// now and stops new bookings for the rest of the Jamaica day.
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireBusiness } from '@/lib/biz'
import { jmDay } from '@/lib/jm-time'
import { parseBody, z } from '@/lib/validate'

export const dynamic = 'force-dynamic'

export async function POST(request: Request, { params }: { params: { id: string } }) {
  const a = await requireBusiness(request, params.id, 'edit_listing')
  if (!a.ok) return a.response
  const parsed = await parseBody(request, z.object({ closed: z.boolean() }))
  if (!parsed.ok) return parsed.response
  const closedOn = parsed.data.closed ? jmDay(new Date()) : null
  await prisma.vendor.update({ where: { id: params.id }, data: { closedOn, ...(parsed.data.closed ? { open: false } : {}) } })
  return NextResponse.json({ closedToday: parsed.data.closed })
}
