// lib/admin-route.ts — the gate for /api/biz/admin/*: ETA admin accounts only.
// These routes log their own AdminAction rows (lib/admin.ts runAdminAction),
// so they don't use requireUser's generic admin log.
import { NextResponse } from 'next/server'
import { requireUser, type AuthResult } from '@/lib/auth-server'

export async function requireAdminUser(request: Request): Promise<AuthResult> {
  const auth = await requireUser(request)
  if (!auth.ok) return auth
  if (auth.user.role !== 'ADMIN') return { ok: false, response: NextResponse.json({ error: 'Only ETA admins can do that', code: 'FORBIDDEN' }, { status: 403 }) }
  return auth
}
