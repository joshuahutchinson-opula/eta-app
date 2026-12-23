// POST { day, partySize, stops } — the real price of a smart package for the
// party: every bookable stop at its own price and nearest free time; walk-in
// stops are paid there. Nothing is booked.
import { NextResponse } from 'next/server'
import { userIdFromRequest } from '@/lib/auth-server'
import { quotePackage } from '@/lib/packages'
import { tripFail } from '@/lib/trip-route'
import { parseBody } from '@/lib/validate'
import { quoteSchema } from '../schema'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  const parsed = await parseBody(request, quoteSchema)
  if (!parsed.ok) return parsed.response
  try {
    return NextResponse.json(await quotePackage(userIdFromRequest(request), parsed.data))
  } catch (error) {
    return tripFail(error)
  }
}
