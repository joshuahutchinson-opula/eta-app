// POST — thumbs up an idea on your trip (again to take it back).
import { NextResponse } from 'next/server'
import { requireUser } from '@/lib/auth-server'
import * as T from '@/lib/trip'
import { tripFail } from '@/lib/trip-route'

export const dynamic = 'force-dynamic'
type P = { params: { stopId: string } }

export async function POST(request: Request, { params }: P) {
  const auth = await requireUser(request)
  if (!auth.ok) return auth.response
  try { return NextResponse.json(await T.likeIdea(auth.user.id, params.stopId)) } catch (e) { return tripFail(e) }
}
