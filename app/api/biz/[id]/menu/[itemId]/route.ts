// PATCH — change a menu item (name, price, photo, sold out…).
// DELETE — take it off the menu. Owner or manager; only this business's items.
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireBusiness } from '@/lib/biz'
import { parseBody } from '@/lib/validate'
import { MENU_SELECT, menuItemSchema } from '../schema'

export const dynamic = 'force-dynamic'

const notFound = () => NextResponse.json({ error: 'Not found' }, { status: 404 })

export async function PATCH(request: Request, { params }: { params: { id: string; itemId: string } }) {
  const a = await requireBusiness(request, params.id, 'edit_listing')
  if (!a.ok) return a.response
  const parsed = await parseBody(request, menuItemSchema.partial())
  if (!parsed.ok) return parsed.response
  const changed = await prisma.menuItem.updateMany({ where: { id: params.itemId, vendorId: params.id }, data: parsed.data })
  if (!changed.count) return notFound()
  return NextResponse.json({ item: await prisma.menuItem.findUnique({ where: { id: params.itemId }, select: MENU_SELECT }) })
}

export async function DELETE(request: Request, { params }: { params: { id: string; itemId: string } }) {
  const a = await requireBusiness(request, params.id, 'edit_listing')
  if (!a.ok) return a.response
  const gone = await prisma.menuItem.deleteMany({ where: { id: params.itemId, vendorId: params.id } })
  return gone.count ? NextResponse.json({ ok: true }) : notFound()
}
