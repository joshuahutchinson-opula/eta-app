// The team (owners only).
// GET    — everyone on the team.
// POST   { email, role, refundLimitCents?, canSeeMoney? } — add someone with an ETA account.
// PATCH  { userId, role?, refundLimitCents?, canSeeMoney? } — change a role or a manager's limits.
// DELETE { userId } — remove them; their access stops on their next request.
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { permissionsOf, requireBusiness } from '@/lib/biz'
import { send, staffAddedEmail } from '@/lib/email'
import { siteUrl } from '@/lib/site-url'
import { shortName } from '@/lib/privacy'
import { parseBody, z } from '@/lib/validate'

export const dynamic = 'force-dynamic'

const role = z.enum(['OWNER', 'MANAGER', 'STAFF', 'DOOR'])

export async function GET(request: Request, { params }: { params: { id: string } }) {
  const a = await requireBusiness(request, params.id, 'owner')
  if (!a.ok) return a.response
  const rows = await prisma.businessMember.findMany({ where: { vendorId: params.id, removedAt: null }, include: { user: { select: { name: true, email: true } } }, orderBy: { createdAt: 'asc' } })
  return NextResponse.json({ staff: rows.map(m => ({ userId: m.userId, name: m.user.name, email: m.user.email, role: m.role, refundLimitCents: m.refundLimitCents, canSeeMoney: m.canSeeMoney, permissions: permissionsOf(m) })) })
}

export async function POST(request: Request, { params }: { params: { id: string } }) {
  const a = await requireBusiness(request, params.id, 'owner')
  if (!a.ok) return a.response
  const parsed = await parseBody(request, z.object({ email: z.string().trim().email(), role, refundLimitCents: z.number().int().min(0).max(10_000_00).optional(), canSeeMoney: z.boolean().optional() }))
  if (!parsed.ok) return parsed.response
  const d = parsed.data
  const user = await prisma.user.findFirst({ where: { email: { equals: d.email, mode: 'insensitive' }, closedAt: null, deletedAt: null }, select: { id: true, email: true, name: true } })
  if (!user) return NextResponse.json({ error: 'They need an ETA account first. Ask them to sign up, then add them.', code: 'NO_ACCOUNT' }, { status: 404 })
  const data = { role: d.role, refundLimitCents: d.role === 'MANAGER' ? d.refundLimitCents ?? 0 : null, canSeeMoney: d.role === 'MANAGER' ? Boolean(d.canSeeMoney) : false, addedById: a.user.id, removedAt: null }
  const m = await prisma.businessMember.upsert({ where: { vendorId_userId: { vendorId: params.id, userId: user.id } }, create: { vendorId: params.id, userId: user.id, ...data }, update: data })
  await send(staffAddedEmail(user.email, a.vendor.name, d.role, `${siteUrl()}/biz`))
  return NextResponse.json({ member: { userId: user.id, name: shortName(user.name), role: m.role, permissions: permissionsOf(m) } }, { status: 201 })
}

export async function PATCH(request: Request, { params }: { params: { id: string } }) {
  const a = await requireBusiness(request, params.id, 'owner')
  if (!a.ok) return a.response
  const parsed = await parseBody(request, z.object({ userId: z.string().min(1), role: role.optional(), refundLimitCents: z.number().int().min(0).max(10_000_00).optional(), canSeeMoney: z.boolean().optional() }))
  if (!parsed.ok) return parsed.response
  const d = parsed.data
  const m = await prisma.businessMember.findUnique({ where: { vendorId_userId: { vendorId: params.id, userId: d.userId } } })
  if (!m || m.removedAt) return NextResponse.json({ error: 'Not on this team' }, { status: 404 })
  if (m.role === 'OWNER' && d.role && d.role !== 'OWNER' && (await lastOwner(params.id))) return NextResponse.json({ error: 'A business needs at least one owner', code: 'LAST_OWNER' }, { status: 409 })
  const next = await prisma.businessMember.update({ where: { id: m.id }, data: { ...(d.role ? { role: d.role } : {}), ...(d.refundLimitCents !== undefined ? { refundLimitCents: d.refundLimitCents } : {}), ...(d.canSeeMoney !== undefined ? { canSeeMoney: d.canSeeMoney } : {}) } })
  return NextResponse.json({ member: { userId: next.userId, role: next.role, refundLimitCents: next.refundLimitCents, canSeeMoney: next.canSeeMoney, permissions: permissionsOf(next) } })
}

export async function DELETE(request: Request, { params }: { params: { id: string } }) {
  const a = await requireBusiness(request, params.id, 'owner')
  if (!a.ok) return a.response
  const parsed = await parseBody(request, z.object({ userId: z.string().min(1) }))
  if (!parsed.ok) return parsed.response
  const m = await prisma.businessMember.findUnique({ where: { vendorId_userId: { vendorId: params.id, userId: parsed.data.userId } } })
  if (!m || m.removedAt) return NextResponse.json({ error: 'Not on this team' }, { status: 404 })
  if (m.role === 'OWNER' && (await lastOwner(params.id))) return NextResponse.json({ error: 'A business needs at least one owner', code: 'LAST_OWNER' }, { status: 409 })
  await prisma.businessMember.update({ where: { id: m.id }, data: { removedAt: new Date() } })
  return NextResponse.json({ removed: true })
}

async function lastOwner(vendorId: string) {
  return (await prisma.businessMember.count({ where: { vendorId, role: 'OWNER', removedAt: null } })) <= 1
}
