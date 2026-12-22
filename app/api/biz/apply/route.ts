// POST — Joining ETA step 1: apply. Creates the business (APPLIED: it can set
// up its listing but can't be seen, paid or booked) with the caller as owner.
import { NextResponse } from 'next/server'
import { City } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { requireUser } from '@/lib/auth-server'
import { bizView } from '@/lib/biz'
import { parseBody, z } from '@/lib/validate'

export const dynamic = 'force-dynamic'

const hours = z.record(z.enum(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']), z.array(z.tuple([z.string().regex(/^\d\d:\d\d$/), z.string().regex(/^\d\d:\d\d$/)])).max(4))

const schema = z.object({
  name: z.string().trim().min(2).max(80),
  types: z.array(z.enum(['VENDOR', 'PROMOTER', 'PARTNER'])).min(1).max(3),
  category: z.enum(['FOOD', 'DRINKS', 'ACTIVITY', 'TRANSPORT', 'WELLNESS', 'BEACH', 'ACCOMMODATION', 'OTHER']),
  city: z.nativeEnum(City),
  neighborhood: z.string().trim().min(2).max(80),
  lat: z.number().min(17).max(19),
  lng: z.number().min(-79).max(-76),
  phone: z.string().trim().min(7).max(20),
  hours,
  photo: z.string().url().max(500),
  broughtBy: z.string().trim().max(60).optional(),
})

export async function POST(request: Request) {
  const auth = await requireUser(request, { message: 'Sign in to apply' })
  if (!auth.ok) return auth.response
  const parsed = await parseBody(request, schema)
  if (!parsed.ok) return parsed.response
  const d = parsed.data
  const v = await prisma.vendor.create({
    data: {
      name: d.name, businessTypes: d.types, category: d.category, city: d.city, neighborhood: d.neighborhood, lat: d.lat, lng: d.lng,
      phone: d.phone, hours: d.hours, images: [d.photo], priceRange: '', description: '', state: 'APPLIED', appliedAt: new Date(),
      broughtBy: d.broughtBy ?? null, isTransport: d.category === 'TRANSPORT', locationSource: 'vendor_gps',
      members: { create: { userId: auth.user.id, role: 'OWNER', addedById: auth.user.id } },
    },
    include: { members: true },
  })
  return NextResponse.json({ business: bizView(v, v.members[0]) }, { status: 201 })
}
