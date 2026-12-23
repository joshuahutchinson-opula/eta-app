// Settings → Signed-in phones (Spec 6).
// GET → { sessions: [{ id, device, lastUsedAt, current }] }
// DELETE { id } signs out one phone; { all: true } signs out everywhere.
import { NextResponse } from 'next/server'
import { requireUser } from '@/lib/auth-server'
import { listSessions, revokeSession, signOutEverywhere } from '@/lib/sessions'
import { parseBody, z } from '@/lib/validate'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const auth = await requireUser(request)
  if (!auth.ok) return auth.response
  return NextResponse.json({ sessions: await listSessions(auth.user.id, auth.user.sessionId) })
}

export async function DELETE(request: Request) {
  const auth = await requireUser(request)
  if (!auth.ok) return auth.response
  const parsed = await parseBody(request, z.union([z.object({ id: z.string().min(1) }), z.object({ all: z.literal(true) })]))
  if (!parsed.ok) return parsed.response
  if ('all' in parsed.data) {
    await signOutEverywhere(auth.user.id)
    return NextResponse.json({ ok: true })
  }
  const ok = await revokeSession(auth.user.id, parsed.data.id)
  return ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: 'Not found' }, { status: 404 })
}
