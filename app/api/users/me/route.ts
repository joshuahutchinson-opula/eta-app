// app/api/users/me/route.ts — the signed-in user's own account.
// GET    → the user (no password).
// PUT    { name?, bio?, homeCountry?, avatarUrl?, emergencyContactName?,
//          emergencyContactPhone?, leaderboardOptIn?, notify*?,
//          instagramHandle?, whatsappNumber?, notifyWhatsapp?,
//          tripStart?, tripEnd? (YYYY-MM-DD, Jamaica days),
//          stayName?, stayCity?, stayAccommodationId?, stayLat?, stayLng?,
//          travelerType? ("LOCAL" | "VISITOR"), currency? ("USD" | "JMD"),
//          cruisePort?, cruiseDay?, cruiseAllAboardAt? (lib/stage.ts) } → updated user.
// DELETE { confirm: "DELETE" } → close the account (Spec 6, lib/account.ts):
//          needs X-Step-Up: close_account. Same as POST /api/account/close.
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { publicUser, requireUser } from '@/lib/auth-server'
import { AccountError, closeAccount } from '@/lib/account'
import { requireStepUp } from '@/lib/step-up'
import { dateOnly, httpsUrl, parseBody, text, z } from '@/lib/validate'
import { CITY_CODES } from '@/lib/regions'
import { normalizeHandle } from '@/lib/instagram'
import { normalizePhone } from '@/lib/whatsapp'
import { jamaicaDayStart } from '@/lib/trip-dates'
import { createTrip, updateTrip } from '@/lib/travel-trips'

/** The current (upcoming or on) trip gets the new dates; without one, a new trip. */
async function bridgeTrip(userId: string, t: { start: string; end: string; city: string; stayName?: string | null }) {
  const current = await prisma.trip.findFirst({ where: { state: { in: ['UPCOMING', 'ACTIVE'] }, members: { some: { userId, isOwner: true } } }, orderBy: { startDay: 'asc' }, select: { id: true } })
  if (current) await updateTrip(userId, current.id, { start: t.start, end: t.end, ...(t.stayName !== undefined ? { stayName: t.stayName } : {}) })
  else await createTrip(userId, { city: t.city, start: t.start, end: t.end, stayName: t.stayName ?? null })
}

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const auth = await requireUser(request)
  if (!auth.ok) return auth.response
  const user = await prisma.user.findUnique({ where: { id: auth.user.id } })
  return NextResponse.json({ user: user ? publicUser(user) : null })
}

const nullableText = (max: number) => text(max).transform(v => v || null).nullable()

const schema = z.object({
  name: text(60).min(1),
  bio: nullableText(280),
  homeCountry: nullableText(60),
  avatarUrl: httpsUrl,
  emergencyContactName: nullableText(60),
  emergencyContactPhone: z.string().trim().max(24).regex(/^[+\d][\d\s().-]{5,}$|^$/, 'Use a phone number with country code').transform(v => v || null).nullable(),
  leaderboardOptIn: z.boolean(),
  notifyBookings: z.boolean(),
  notifyEvents: z.boolean(),
  notifyDeals: z.boolean(),
  notifyLive: z.boolean(),
  notifyCrew: z.boolean(),
  notifyTrips: z.boolean(),
  notifyWhatsapp: z.boolean(),
  instagramHandle: z.string().max(80).nullable().transform((v, ctx) => {
    if (!v || !v.trim()) return null
    const h = normalizeHandle(v)
    if (!h) ctx.addIssue({ code: 'custom', message: 'Use your Instagram username, like @yourname' })
    return h
  }),
  // One account per phone number (fraud protection): unique across users.
  phone: z.string().max(24).nullable().transform((v, ctx) => {
    if (!v || !v.trim()) return null
    const n = normalizePhone(v)
    if (!n) ctx.addIssue({ code: 'custom', message: 'Use a phone number with country code' })
    return n
  }),
  // "MM-DD": double points on your birthday (Explorer and up).
  birthday: z.string().regex(/^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, 'Use month and day').nullable(),
  whatsappNumber: z.string().max(24).nullable().transform((v, ctx) => {
    if (!v || !v.trim()) return null
    const n = normalizePhone(v)
    if (!n) ctx.addIssue({ code: 'custom', message: 'Use a phone number with country code' })
    return n
  }),
  tripStart: dateOnly.nullable(),
  tripEnd: dateOnly.nullable(),
  stayName: nullableText(120),
  stayCity: z.enum(CITY_CODES as [string, ...string[]]).nullable(),
  stayAccommodationId: z.string().max(64).nullable(),
  stayLat: z.number().finite().min(-90).max(90).nullable(),
  stayLng: z.number().finite().min(-180).max(180).nullable(),
  travelerType: z.enum(['LOCAL', 'VISITOR']).nullable(),
  // The currency the app shows (Spec 1). Defaults to JMD for locals.
  currency: z.enum(['USD', 'JMD']),
  cruisePort: z.enum(['OCHO_RIOS', 'FALMOUTH', 'MONTEGO_BAY']).nullable(),
  cruiseDay: dateOnly.nullable(),
  cruiseAllAboardAt: z.string().datetime().nullable()
}).partial()

export async function PUT(request: Request) {
  const auth = await requireUser(request, { message: 'Log in to edit your profile' })
  if (!auth.ok) return auth.response
  const parsed = await parseBody(request, schema)
  if (!parsed.ok) return parsed.response
  const { tripStart, tripEnd, stayCity, cruisePort, cruiseAllAboardAt, ...rest } = parsed.data
  const start = tripStart === undefined ? undefined : tripStart ? jamaicaDayStart(tripStart) : null
  const end = tripEnd === undefined ? undefined : tripEnd ? jamaicaDayStart(tripEnd) : null
  if (start && end && end < start) return NextResponse.json({ error: 'The trip can’t end before it starts', code: 'INVALID_BODY' }, { status: 400 })
  if (rest.notifyWhatsapp && rest.whatsappNumber === null) return NextResponse.json({ error: 'Add your WhatsApp number first', code: 'INVALID_BODY' }, { status: 400 })
  if (rest.phone) {
    const taken = await prisma.user.findFirst({ where: { phone: rest.phone, id: { not: auth.user.id } }, select: { id: true } })
    if (taken) return NextResponse.json({ error: 'That phone number is already on another ETA account', code: 'PHONE_TAKEN' }, { status: 409 })
  }
  // Birthday can be set once (no moving it to farm double points).
  if (rest.birthday !== undefined) {
    const had = await prisma.user.findUnique({ where: { id: auth.user.id }, select: { birthday: true } })
    if (had?.birthday && had.birthday !== rest.birthday) return NextResponse.json({ error: 'Your birthday is already set — contact ETA to change it', code: 'BIRTHDAY_SET' }, { status: 409 })
  }
  try {
    const before = start !== undefined || end !== undefined
      ? await prisma.user.findUnique({ where: { id: auth.user.id }, select: { tripStart: true, tripEnd: true } })
      : null
    const sameTime = (a: Date | null | undefined, b: Date | null | undefined) => (a?.getTime() ?? null) === (b?.getTime() ?? null)
    const datesChanged = Boolean(before) && !((start === undefined || sameTime(start, before!.tripStart)) && (end === undefined || sameTime(end, before!.tripEnd)))
    // Saying where they live sets the default currency, unless they pick one.
    const currencyDefault = rest.currency === undefined && rest.travelerType ? { currency: rest.travelerType === 'LOCAL' ? 'JMD' : 'USD' } : {}
    const data = {
      ...rest,
      ...currencyDefault,
      ...(start !== undefined ? { tripStart: start } : {}),
      ...(end !== undefined ? { tripEnd: end } : {}),
      ...(stayCity !== undefined ? { stayCity: stayCity as never } : {}),
      ...(cruisePort !== undefined ? { cruisePort: cruisePort as never } : {}),
      ...(cruiseAllAboardAt !== undefined ? { cruiseAllAboardAt: cruiseAllAboardAt ? new Date(cruiseAllAboardAt) : null } : {}),
      // A new trip gets its own "planning your next trip?" nudge later.
      ...(datesChanged ? { homeNudgeSentAt: null } : {})
    }
    let user = await prisma.user.update({ where: { id: auth.user.id }, data })
    // Older screens send trip dates here: keep the travel trip in step.
    if (tripStart && tripEnd) {
      await bridgeTrip(auth.user.id, { start: tripStart, end: tripEnd, city: (stayCity as string | null | undefined) ?? user.stayCity ?? user.city, stayName: rest.stayName })
      user = (await prisma.user.findUnique({ where: { id: auth.user.id } })) ?? user
    }
    return NextResponse.json({ user: publicUser(user) })
  } catch (error) {
    console.error('Error updating profile:', error)
    return NextResponse.json({ error: 'Something went wrong — try again' }, { status: 500 })
  }
}

export async function DELETE(request: Request) {
  const auth = await requireUser(request)
  if (!auth.ok) return auth.response
  const parsed = await parseBody(request, z.object({ confirm: z.literal('DELETE') }))
  if (!parsed.ok) return NextResponse.json({ error: 'Confirm by sending { confirm: "DELETE" }' }, { status: 400 })
  const step = requireStepUp(request, auth.user.id, 'close_account')
  if (step) return step
  try {
    return NextResponse.json({ ok: true, ...(await closeAccount(auth.user.id)) })
  } catch (error) {
    if (error instanceof AccountError) return NextResponse.json({ error: error.message, code: error.code }, { status: 409 })
    console.error('Account deletion failed:', error)
    return NextResponse.json({ error: 'Something went wrong — try again' }, { status: 500 })
  }
}
