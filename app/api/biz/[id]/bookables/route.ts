// The business's availability (Spec 3): GET the bookable items (tables,
// experiences, rides); POST a new one. Without any, guests see Call or
// Message instead of Book.
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireBusiness } from '@/lib/biz'
import { parseBody } from '@/lib/validate'
import { createBookable } from '@/lib/bookables'
import { bookableSchema } from './schema'

export const dynamic = 'force-dynamic'

export async function GET(request: Request, { params }: { params: { id: string } }) {
  const a = await requireBusiness(request, params.id, 'bookings')
  if (!a.ok) return a.response
  return NextResponse.json({ bookables: await prisma.bookable.findMany({ where: { vendorId: params.id }, orderBy: { createdAt: 'asc' } }) })
}

export async function POST(request: Request, { params }: { params: { id: string } }) {
  const a = await requireBusiness(request, params.id, 'edit_listing')
  if (!a.ok) return a.response
  const parsed = await parseBody(request, bookableSchema)
  if (!parsed.ok) return parsed.response
  return NextResponse.json({ bookable: await createBookable(params.id, parsed.data) }, { status: 201 })
}
