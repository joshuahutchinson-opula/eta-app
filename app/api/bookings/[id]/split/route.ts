// POST /api/bookings/:id/split { choice: COVER | CANCEL } — time's up and some
// shares weren't paid: the booker covers the rest from their own wallet, or
// cancels and everyone who paid gets it all back (Spec 4).
import { NextResponse } from 'next/server'
import { requireUser } from '@/lib/auth-server'
import { decideSplit, sharesView, SplitError } from '@/lib/splits'
import { parseBody, z } from '@/lib/validate'

export const dynamic = 'force-dynamic'

export async function POST(request: Request, { params }: { params: { id: string } }) {
  const auth = await requireUser(request, { phone: true })
  if (!auth.ok) return auth.response
  const parsed = await parseBody(request, z.object({ choice: z.enum(['COVER', 'CANCEL']) }))
  if (!parsed.ok) return parsed.response
  try {
    await decideSplit(auth.user.id, params.id, parsed.data.choice)
    return NextResponse.json(await sharesView(params.id, auth.user.id))
  } catch (e) {
    if (e instanceof SplitError) return NextResponse.json({ error: e.message, code: e.code, ...e.extra }, { status: e.status })
    throw e
  }
}
