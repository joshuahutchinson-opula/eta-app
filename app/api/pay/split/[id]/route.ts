// GET /api/pay/split/:id — the split as this person sees it: the bill's lines
// and who picked them, their part, what's left and who has paid.
import { NextResponse } from 'next/server'
import { requireUser } from '@/lib/auth-server'
import { SplitError } from '@/lib/splits'
import { splitView } from '@/lib/table-split'

export const dynamic = 'force-dynamic'

export async function GET(request: Request, { params }: { params: { id: string } }) {
  const auth = await requireUser(request)
  if (!auth.ok) return auth.response
  try {
    return NextResponse.json(await splitView(params.id, auth.user.id))
  } catch (e) {
    if (e instanceof SplitError) return NextResponse.json({ error: e.message, code: e.code }, { status: e.status })
    throw e
  }
}
