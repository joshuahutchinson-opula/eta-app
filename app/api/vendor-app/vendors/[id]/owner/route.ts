// POST /api/vendor-app/vendors/:id/owner (ADMIN) { email, name?, password? }
// — gives the vendor its owner login (VENDOR role):
//   · an existing account with that email becomes the owner (and a VENDOR,
//     unless it's an ADMIN);
//   · otherwise a new VENDOR account is created. With a password, they can
//     sign in straight away; without one, they're emailed a 7-day "set your
//     password" invite (the link is also returned while email isn't set up,
//     so it can be passed on by hand).
// → { owner: { id, email, name, role }, created, inviteUrl? }
import { NextResponse } from 'next/server'
import bcrypt from 'bcryptjs'
import { prisma } from '@/lib/prisma'
import { requireUser } from '@/lib/auth-server'
import { sendVendorInvite } from '@/lib/auth-tokens'
import { emailConfigured } from '@/lib/email'
import { absoluteUrl } from '@/lib/site-url'
import { parseBody, text, z } from '@/lib/validate'

export const dynamic = 'force-dynamic'

const schema = z.object({
  email: z.string().trim().toLowerCase().email('Please enter a valid email address.').max(254),
  name: text(80).optional(),
  password: z.string().min(8).max(200).optional()
})

export async function POST(request: Request, { params }: { params: { id: string } }) {
  const auth = await requireUser(request, { role: 'ADMIN' })
  if (!auth.ok) return auth.response
  const parsed = await parseBody(request, schema)
  if (!parsed.ok) return parsed.response
  const { email, password } = parsed.data
  try {
    const vendor = await prisma.vendor.findUnique({ where: { id: params.id }, select: { id: true, name: true } })
    if (!vendor) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    const existing = await prisma.user.findFirst({ where: { email: { equals: email, mode: 'insensitive' } }, select: { id: true, role: true, deletedAt: true } })
    if (existing?.deletedAt) return NextResponse.json({ error: 'This account was deleted' }, { status: 409 })
    const name = parsed.data.name?.trim() || vendor.name
    const owner = existing
      ? await prisma.user.findUniqueOrThrow({ where: { id: existing.id }, select: { id: true, email: true, name: true, role: true } })
      : await prisma.user.create({
          data: {
            email, name,
            // The admin vouches for the address; the invite link proves it too.
            emailVerifiedAt: new Date(),
            ...(password ? { password: await bcrypt.hash(password, 10) } : {})
          },
          select: { id: true, email: true, name: true, role: true }
        })
    // Linked to the business as its owner (Spec 6); the person's own account is unchanged.
    await prisma.vendor.update({ where: { id: vendor.id }, data: { ownerId: owner.id } })
    await prisma.businessMember.upsert({
      where: { vendorId_userId: { vendorId: vendor.id, userId: owner.id } },
      create: { vendorId: vendor.id, userId: owner.id, role: 'OWNER', canSeeMoney: true, addedById: auth.user.id },
      update: { role: 'OWNER', removedAt: null, canSeeMoney: true },
    })
    let inviteUrl: string | undefined
    if (!existing && !password) {
      const token = await sendVendorInvite(owner, vendor.name)
      if (!emailConfigured()) inviteUrl = absoluteUrl(`/reset-password?token=${token}`)
    }
    return NextResponse.json({ owner, created: !existing, ...(inviteUrl ? { inviteUrl } : {}) }, { status: existing ? 200 : 201 })
  } catch (error) {
    console.error('Error setting vendor owner:', error)
    return NextResponse.json({ error: 'Something went wrong — try again' }, { status: 500 })
  }
}
