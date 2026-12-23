// POST — End trip early. The organiser ends it for everyone (wallets
// refunded once, unless Keep my balance); anyone else leaves and their own
// wallet goes back.
import { NextResponse } from 'next/server'
import { requireUser } from '@/lib/auth-server'
import { parseBody, z } from '@/lib/validate'
import * as T from '@/lib/trip'
import { tripFail } from '@/lib/trip-route'

export const dynamic = 'force-dynamic'
type P = { params: { id: string } }

export async function POST(request: Request, { params }: P) {
  const auth = await requireUser(request)
  if (!auth.ok) return auth.response
  try { return NextResponse.json(await T.endTripEarly(auth.user.id, params.id)) } catch (e) { return tripFail(e) }
}
