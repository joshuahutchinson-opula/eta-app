// lib/vendor-app.ts — the gate for /api/vendor-app/vendors/:id/* (the
// Business App): a member of the business whose role allows the action
// (lib/biz.ts has the staff roles table). ETA admins may help with the
// listing, bookings and the door, with a written reason that's logged.
import type { NextResponse } from 'next/server'
import type { AuthedUser } from '@/lib/auth-server'
import { requireBusiness, type BizPermission } from '@/lib/biz'

type Access = { ok: true; user: AuthedUser; vendor: { id: string; name: string } } | { ok: false; response: NextResponse }

export async function requireVendorAccess(request: Request, vendorId: string, perm: BizPermission = 'edit_listing'): Promise<Access> {
  const a = await requireBusiness(request, vendorId, perm)
  if (!a.ok) return a
  return { ok: true, user: a.user, vendor: { id: a.vendor.id, name: a.vendor.name } }
}
