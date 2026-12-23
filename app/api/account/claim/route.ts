// POST — after signing up or in, the app sends what the guest did on the
// phone (saved places, the planned trip, trip invites) and the links they
// used before signing up (Bring Your Crew, trip, partner hotel).
import { NextResponse } from 'next/server'
import { requireUser } from '@/lib/auth-server'
import { claimGuestData } from '@/lib/account'
import { dateOnly, parseBody, z } from '@/lib/validate'

export const dynamic = 'force-dynamic'

const schema = z.object({
  referralCode: z.string().trim().max(32).nullish(),
  partnerCode: z.string().trim().max(32).nullish(),
  tripCode: z.string().trim().max(32).nullish(),
  saved: z.array(z.object({ kind: z.enum(['VENDOR', 'EXPERIENCE', 'EVENT']), refId: z.string().max(64) })).max(500).optional(),
  trip: z.object({ city: z.string().max(40), start: dateOnly, end: dateOnly, stayName: z.string().max(120).nullish() }).nullish(),
  invites: z.array(z.string().max(32)).max(20).optional(),
})

export async function POST(request: Request) {
  const auth = await requireUser(request)
  if (!auth.ok) return auth.response
  const parsed = await parseBody(request, schema)
  if (!parsed.ok) return parsed.response
  return NextResponse.json(await claimGuestData(auth.user.id, parsed.data))
}
