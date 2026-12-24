// POST — Joining ETA: apply after step 2 (what you do, where you are; plan
// decision 5). Creates the business as a draft application (APPLIED: it can
// set up its listing but can't be seen, paid or booked) with the caller as
// owner. Name, phone, hours and a photo can come now or later: they're needed
// before ETA approves (lib/biz approvalMissing), not before sending.
import { NextResponse } from 'next/server'
import { City } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { requireUser } from '@/lib/auth-server'
import { bizView, draftName } from '@/lib/biz'
import { parseBody, z } from '@/lib/validate'

export const dynamic = 'force-dynamic'

const hours = z.record(z.enum(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']), z.array(z.tuple([z.string().regex(/^\d\d:\d\d$/), z.string().regex(/^\d\d:\d\d$/)])).max(4))

const schema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  types: z.array(z.enum(['VENDOR', 'PROMOTER', 'PARTNER'])).min(1).max(3),
  category: z.enum(['FOOD', 'DRINKS', 'ACTIVITY', 'TRANSPORT', 'WELLNESS', 'BEACH', 'ACCOMMODATION', 'OTHER']),
  city: z.nativeEnum(City),
  neighborhood: z.string().trim().min(2).max(80),
  lat: z.number().min(17).max(19),
  lng: z.number().min(-79).max(-76),
  phone: z.string().trim().min(7).max(20).optional(),
  hours: hours.optional(),
  photo: z.string().url().max(500).optional(),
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
      name: d.name ?? draftName(d.neighborhood), businessTypes: d.types, category: d.category, city: d.city, neighborhood: d.neighborhood, lat: d.lat, lng: d.lng,
      phone: d.phone ?? null, hours: d.hours ?? undefined, images: d.photo ? [d.photo] : [], priceRange: '', description: '', state: 'APPLIED', appliedAt: new Date(),
      broughtBy: d.broughtBy ?? null, isTransport: d.category === 'TRANSPORT', locationSource: 'vendor_gps',
      members: { create: { userId: auth.user.id, role: 'OWNER', addedById: auth.user.id } },
    },
    include: { members: true },
  })
  return NextResponse.json({ business: bizView(v, v.members[0]) }, { status: 201 })
}
