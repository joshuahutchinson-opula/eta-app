// /api/vendor-app/vendors — vendors, for the vendor app and admin.
// GET  → the vendors the caller can run (an ADMIN: all of them; a VENDOR:
//        the ones they own), with each one's QR card code.
// POST (ADMIN) { name, category, city, neighborhood, lat, lng, priceRange?,
//        description?, phone?, whatsapp?, website?, instagram?, images?,
//        hours?, acceptsReservations?, indoor?, isTransport? }
//      → { vendor, qr: { token, code, url, issuedAt, svgUrl } }: the vendor
//        is created and its printable QR card issued straight away. Invite
//        its owner with POST /api/vendor-app/vendors/:id/owner.
import { NextResponse } from 'next/server'
import { City, VendorCategory } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { requireUser } from '@/lib/auth-server'
import { displayCode, qrCardFor, qrUrl } from '@/lib/vendor-qr'
import { httpsUrl, lat, lng, parseBody, text, z } from '@/lib/validate'

export const dynamic = 'force-dynamic'

const hours = z.record(z.enum(['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']), z.array(z.tuple([z.string().regex(/^\d{2}:\d{2}$/), z.string().regex(/^\d{2}:\d{2}$/)])).max(4))

const schema = z.object({
  name: text(120).min(2),
  category: z.nativeEnum(VendorCategory),
  city: z.nativeEnum(City),
  neighborhood: text(80).min(2),
  lat,
  lng,
  priceRange: z.enum(['$', '$$', '$$$', '$$$$']).default('$$'),
  description: text(2000).default(''),
  phone: text(30).optional(),
  whatsapp: text(30).optional(),
  website: httpsUrl.optional(),
  instagram: text(60).optional(),
  images: z.array(httpsUrl).max(20).default([]),
  hours: hours.optional(),
  acceptsReservations: z.boolean().default(false),
  indoor: z.boolean().default(false),
  isTransport: z.boolean().default(false)
})

function qrBody(vendorId: string, card: { token: string; issuedAt: Date }) {
  return { token: card.token, code: displayCode(card.token), url: qrUrl(card.token), issuedAt: card.issuedAt, svgUrl: `/api/vendor-app/vendors/${vendorId}/qr?format=svg` }
}

export async function GET(request: Request) {
  const auth = await requireUser(request)
  if (!auth.ok) return auth.response
  if (auth.user.role !== 'ADMIN' && auth.user.role !== 'VENDOR') return NextResponse.json({ error: 'Only vendors or ETA admins can do that', code: 'FORBIDDEN' }, { status: 403 })
  try {
    const vendors = await prisma.vendor.findMany({
      where: { isMock: false, ...(auth.user.role === 'ADMIN' ? {} : { members: { some: { userId: auth.user.id, removedAt: null } } }) },
      orderBy: { name: 'asc' },
      select: { id: true, name: true, category: true, city: true, neighborhood: true, images: true, ownerId: true, owner: { select: { email: true, name: true } }, qrCard: { select: { token: true, issuedAt: true } } }
    })
    return NextResponse.json({ vendors: vendors.map(({ qrCard, ...v }) => ({ ...v, qr: qrCard ? qrBody(v.id, qrCard) : null })) })
  } catch (error) {
    console.error('Error listing vendor-app vendors:', error)
    return NextResponse.json({ error: 'Something went wrong — try again' }, { status: 500 })
  }
}

export async function POST(request: Request) {
  const auth = await requireUser(request, { role: 'ADMIN' })
  if (!auth.ok) return auth.response
  const parsed = await parseBody(request, schema)
  if (!parsed.ok) return parsed.response
  const d = parsed.data
  try {
    const vendor = await prisma.vendor.create({
      data: {
        name: d.name, category: d.category, city: d.city, neighborhood: d.neighborhood, lat: d.lat, lng: d.lng,
        priceRange: d.priceRange, description: d.description, images: d.images, videos: [],
        phone: d.phone || null, whatsapp: d.whatsapp || null, website: d.website ?? null, instagram: d.instagram || null,
        hours: d.hours ?? undefined, acceptsReservations: d.acceptsReservations, indoor: d.indoor, isTransport: d.isTransport
      }
    })
    const card = await qrCardFor(vendor.id)
    return NextResponse.json({ vendor, qr: qrBody(vendor.id, card) }, { status: 201 })
  } catch (error) {
    console.error('Error creating vendor:', error)
    return NextResponse.json({ error: 'Something went wrong — try again' }, { status: 500 })
  }
}
