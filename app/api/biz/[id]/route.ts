// GET   — the business as its team sees it (any member).
// PATCH — edit the listing (owner or manager). Most changes go live at once;
//         name and location changes wait for ETA (pendingChanges) once the
//         business has been approved. An approved business goes live the
//         moment its set-up checklist is done.
import { NextResponse } from 'next/server'
import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { bizView, requireBusiness, tryGoLive } from '@/lib/biz'
import { parseBody, z } from '@/lib/validate'

export const dynamic = 'force-dynamic'

export async function GET(request: Request, { params }: { params: { id: string } }) {
  const a = await requireBusiness(request, params.id, 'take_payments').then(r => r.ok ? r : requireBusiness(request, params.id, 'door'))
  if (!a.ok) return a.response
  const v = await prisma.vendor.findUniqueOrThrow({ where: { id: params.id } })
  return NextResponse.json({ business: bizView(v, a.member) })
}

const hhmm = z.string().regex(/^\d\d:\d\d$/)
const schema = z.object({
  name: z.string().trim().min(2).max(80),
  lat: z.number().min(17).max(19),
  lng: z.number().min(-79).max(-76),
  neighborhood: z.string().trim().min(2).max(80),
  description: z.string().trim().max(2000),
  images: z.array(z.string().url().max(500)).max(30),
  videos: z.array(z.string().url().max(500)).max(10),
  hours: z.record(z.enum(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']), z.array(z.tuple([hhmm, hhmm])).max(4)),
  priceRange: z.string().max(10),
  phone: z.string().trim().min(7).max(20),
  category: z.enum(['FOOD', 'DRINKS', 'ACTIVITY', 'TRANSPORT', 'WELLNESS', 'BEACH', 'ACCOMMODATION', 'OTHER']),
  labels: z.array(z.string().trim().min(2).max(30)).max(20),
  bestTimes: z.array(z.enum(['morning', 'afternoon', 'evening', 'late'])).max(4),
  visitMinutes: z.number().int().min(5).max(24 * 60).nullable(),
  adultOnly: z.boolean(),
  acceptsReservations: z.boolean(),
  broughtBy: z.string().trim().max(60),
}).partial()

const CHECKED = ['name', 'lat', 'lng', 'neighborhood'] as const

export async function PATCH(request: Request, { params }: { params: { id: string } }) {
  const a = await requireBusiness(request, params.id, 'edit_listing')
  if (!a.ok) return a.response
  const parsed = await parseBody(request, schema)
  if (!parsed.ok) return parsed.response
  const d = parsed.data
  const current = await prisma.vendor.findUniqueOrThrow({ where: { id: params.id }, select: { state: true, pendingChanges: true } })
  const direct: Record<string, unknown> = { ...d }
  const pending: Record<string, unknown> = { ...((current.pendingChanges as object | null) ?? {}) }
  // Before approval nothing is public yet, so name and location change directly.
  const checked = current.state !== 'APPLIED' && current.state !== 'DECLINED'
  if (checked) for (const k of CHECKED) if (k in d) { pending[k] = d[k]; delete direct[k] }
  // Who brought them counts only while they're still applying.
  if (!(current.state === 'APPLIED') && 'broughtBy' in d) delete direct.broughtBy
  if (d.labels) direct.labels = Array.from(new Set(d.labels.map(l => l.toLowerCase())))
  const v = await prisma.vendor.update({
    where: { id: params.id },
    data: { ...direct, ...(Object.keys(pending).length ? { pendingChanges: pending as Prisma.InputJsonValue } : {}) } as Prisma.VendorUpdateInput,
  })
  const state = await tryGoLive(params.id)
  return NextResponse.json({ business: { ...bizView(v, a.member), state }, waitingForEta: checked ? CHECKED.filter(k => k in d) : [] })
}
