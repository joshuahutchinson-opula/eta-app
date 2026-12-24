// Menu (redesign Listing editor "Menu"): the business's menu items, sold-out
// ones too.
// GET  — the menu in order (anyone on the team who takes payments or edits).
// POST { name, price?, … } — add an item at the end (owner or manager).
// PUT  { order: [ids] } — reorder (owner or manager).
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireBusiness } from '@/lib/biz'
import { parseBody, z } from '@/lib/validate'
import { MENU_SELECT, menuItemSchema } from './schema'

export const dynamic = 'force-dynamic'

const MAX_ITEMS = 300

export async function GET(request: Request, { params }: { params: { id: string } }) {
  const a = await requireBusiness(request, params.id, 'take_payments').then(r => r.ok ? r : requireBusiness(request, params.id, 'edit_listing'))
  if (!a.ok) return a.response
  const items = await prisma.menuItem.findMany({ where: { vendorId: params.id }, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }], select: MENU_SELECT })
  return NextResponse.json({ items })
}

export async function POST(request: Request, { params }: { params: { id: string } }) {
  const a = await requireBusiness(request, params.id, 'edit_listing')
  if (!a.ok) return a.response
  const parsed = await parseBody(request, menuItemSchema)
  if (!parsed.ok) return parsed.response
  const count = await prisma.menuItem.count({ where: { vendorId: params.id } })
  if (count >= MAX_ITEMS) return NextResponse.json({ error: `A menu can have up to ${MAX_ITEMS} items`, code: 'TOO_MANY' }, { status: 400 })
  const last = await prisma.menuItem.findFirst({ where: { vendorId: params.id }, orderBy: { sortOrder: 'desc' }, select: { sortOrder: true } })
  const item = await prisma.menuItem.create({ data: { ...parsed.data, vendorId: params.id, sortOrder: (last?.sortOrder ?? -1) + 1 }, select: MENU_SELECT })
  return NextResponse.json({ item }, { status: 201 })
}

export async function PUT(request: Request, { params }: { params: { id: string } }) {
  const a = await requireBusiness(request, params.id, 'edit_listing')
  if (!a.ok) return a.response
  const parsed = await parseBody(request, z.object({ order: z.array(z.string().min(1).max(40)).max(MAX_ITEMS) }))
  if (!parsed.ok) return parsed.response
  const mine = new Set((await prisma.menuItem.findMany({ where: { vendorId: params.id }, select: { id: true } })).map(i => i.id))
  const order = parsed.data.order.filter(id => mine.has(id))
  await prisma.$transaction(order.map((id, i) => prisma.menuItem.update({ where: { id }, data: { sortOrder: i } })))
  const items = await prisma.menuItem.findMany({ where: { vendorId: params.id }, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }], select: MENU_SELECT })
  return NextResponse.json({ items })
}
