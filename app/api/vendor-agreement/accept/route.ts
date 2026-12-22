// POST { vendorId, typedName } — the owner accepts (one tap and a typed name); records that a vendor accepted the
// current Vendor Agreement (lib/legal.ts VENDOR_AGREEMENT_VERSION). The
// caller must be an owner of the business.
// GET ?vendorId= — whether that vendor has accepted the current version.
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { canActForVendor, requireUser } from '@/lib/auth-server'
import { VENDOR_AGREEMENT_VERSION } from '@/lib/legal'
import { id, parseBody, z } from '@/lib/validate'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const auth = await requireUser(request)
  if (!auth.ok) return auth.response
  const vendorId = new URL(request.url).searchParams.get('vendorId')
  if (!vendorId || !(await canActForVendor(auth.user, vendorId, 'take_payments'))) return NextResponse.json({ error: 'Only the business can see this' }, { status: 403 })
  const row = await prisma.vendorAgreementAcceptance.findUnique({ where: { vendorId_version: { vendorId, version: VENDOR_AGREEMENT_VERSION } } })
  return NextResponse.json({ version: VENDOR_AGREEMENT_VERSION, accepted: Boolean(row), acceptedAt: row?.acceptedAt ?? null })
}

export async function POST(request: Request) {
  const auth = await requireUser(request)
  if (!auth.ok) return auth.response
  const parsed = await parseBody(request, z.object({ vendorId: id, typedName: z.string().trim().min(2).max(120) }))
  if (!parsed.ok) return parsed.response
  const { vendorId, typedName } = parsed.data
  try {
    if (!(await canActForVendor(auth.user, vendorId, 'owner'))) return NextResponse.json({ error: 'Only the owner can accept the agreement' }, { status: 403 })
    const row = await prisma.vendorAgreementAcceptance.upsert({
      where: { vendorId_version: { vendorId, version: VENDOR_AGREEMENT_VERSION } },
      create: { vendorId, version: VENDOR_AGREEMENT_VERSION, acceptedByUserId: auth.user.id, typedName },
      update: { typedName, acceptedByUserId: auth.user.id }
    })
    return NextResponse.json({ version: row.version, acceptedAt: row.acceptedAt }, { status: 201 })
  } catch (error) {
    console.error('Error recording agreement:', error)
    return NextResponse.json({ error: 'Something went wrong — try again' }, { status: 500 })
  }
}
