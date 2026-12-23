// Test helpers: make people and businesses in the test database, sign them
// in (a real Session row and token), and call route handlers directly.
import { randomUUID } from 'node:crypto'
import { prisma } from '@/lib/prisma'
import { createSession } from '@/lib/sessions'
import { testOutbox } from '@/lib/email'

export const uid = () => randomUUID().slice(0, 8)

export interface MakeUser {
  name?: string
  email?: string
  emailVerified?: boolean
  /** Defaults to true: a guest who pays has a verified phone (Spec 6). Pass false for the email-only step. */
  phoneVerified?: boolean
  role?: 'EXPLORER' | 'ADMIN'
  wallet?: number
  dateOfBirth?: string
  ageConfirmed?: boolean
  idVerified?: boolean
  paused?: boolean
  password?: string
  travelerType?: 'LOCAL' | 'VISITOR'
}

export async function makeUser(o: MakeUser = {}) {
  const id = uid()
  const u = await prisma.user.create({
    data: {
      name: o.name ?? `Test Person${id}`,
      email: o.email ?? `t-${id}@example.test`,
      role: o.role ?? 'EXPLORER',
      emailVerifiedAt: o.emailVerified === false ? null : new Date(),
      phone: o.phoneVerified !== false ? `+1876${String(Math.floor(Math.random() * 1e7)).padStart(7, '0')}` : null,
      phoneVerifiedAt: o.phoneVerified !== false ? new Date() : null,
      dateOfBirth: o.dateOfBirth ?? null,
      ageConfirmedAt: o.ageConfirmed || o.idVerified ? new Date() : null,
      idVerifiedAt: o.idVerified ? new Date() : null,
      idPhotoUrl: o.idVerified ? 'https://img.example.test/face.jpg' : null,
      pausedAt: o.paused ? new Date() : null,
      password: o.password ?? null,
      travelerType: o.travelerType ?? 'VISITOR',
    },
  })
  if (o.wallet) await setWallet(u.id, o.wallet)
  return o.wallet ? prisma.user.findUniqueOrThrow({ where: { id: u.id } }) : u
}

/**
 * Sets a wallet's card money (dollars) the way money really gets there: a
 * confirmed test top-up for any increase, an ETA adjustment for a decrease.
 * The ledger stays the source of truth (Spec 1).
 */
export async function setWallet(userId: string, dollars: number, o: { at?: Date } = {}) {
  const { ACC, syncWallet, walletParts } = await import('@/lib/ledger')
  const want = Math.round(dollars * 100)
  await prisma.$transaction(async tx => {
    const now = (await walletParts(tx, userId)).cardCents
    const diff = want - now
    if (diff > 0) {
      const t = await tx.topUp.create({ data: { userId, amountCents: diff, status: 'CONFIRMED', confirmedCents: diff, requestKey: `test-${uid()}`, wipayRef: `test-${uid()}`, threeDS: 'Y', confirmedAt: o.at ?? new Date(), createdAt: o.at ?? new Date() } })
      await tx.moneyLine.createMany({ data: [{ account: ACC.wallet(userId), cents: diff, kind: 'topup', topUpId: t.id }, { account: ACC.wipay, cents: -diff, kind: 'topup', topUpId: t.id }] })
    } else if (diff < 0) {
      await tx.moneyLine.createMany({ data: [{ account: ACC.wallet(userId), cents: diff, kind: 'adjust' }, { account: ACC.adjust, cents: -diff, kind: 'adjust' }] })
    }
    await syncWallet(tx, userId)
  })
}

/** Signs the user in on a (new) phone; returns the bearer token. */
export async function signIn(user: { id: string; role: 'EXPLORER' | 'VENDOR' | 'ADMIN'; tokenVersion: number; email: string }, deviceId: string = uid()) {
  return createSession(user, null, { deviceId })
}

export async function makeVendor(o: { name?: string; adultOnly?: boolean; ownerId?: string; category?: string; state?: 'APPLIED' | 'APPROVED' | 'LIVE' | 'PAUSED' | 'DECLINED' | 'REMOVED' } = {}) {
  const v = await prisma.vendor.create({
    data: {
      name: o.name ?? `Test Vendor ${uid()}`,
      category: (o.category ?? 'FOOD') as never,
      city: 'NEGRIL',
      description: 'A test vendor',
      neighborhood: 'West End',
      lat: 18.27,
      lng: -78.36,
      priceRange: '$$',
      adultOnly: o.adultOnly ?? false,
      visibleInMarketplace: true,
      state: o.state ?? 'LIVE',
    },
  })
  if (o.ownerId) await prisma.businessMember.create({ data: { vendorId: v.id, userId: o.ownerId, role: 'OWNER', canSeeMoney: true } })
  return v
}

export async function makeEvent(o: {
  title?: string; adultOnly?: boolean; startAt?: Date; endAt?: Date; vendorId?: string
  refundRule?: 'NONE' | 'DAYS_7' | 'HOURS_24'; sellBack?: boolean; reentry?: boolean; qrMode?: 'FIXED' | 'LIVE'; earlyAccessUntil?: Date
} = {}) {
  return prisma.event.create({
    data: {
      title: o.title ?? `Test Event ${uid()}`,
      promoterName: 'Test Promoter',
      description: 'A test event',
      startAt: o.startAt ?? new Date(Date.now() + 5 * 86_400_000),
      endAt: o.endAt ?? null,
      venueName: 'Test Venue',
      city: 'NEGRIL',
      adultOnly: o.adultOnly ?? false,
      vendorId: o.vendorId ?? null,
      inAppTickets: true,
      refundRule: o.refundRule ?? 'NONE',
      sellBack: o.sellBack ?? true,
      reentry: o.reentry ?? false,
      qrMode: o.qrMode ?? 'FIXED',
      earlyAccessUntil: o.earlyAccessUntil ?? null,
    } as never,
  })
}

/** A ticket type on an event (Spec 5). US cents. */
export async function makeTicketType(eventId: string, o: {
  name?: string; kind?: 'FREE' | 'PAID' | 'EARLY_BIRD' | 'VIP' | 'TABLE'; priceCents?: number; quantity?: number; taken?: number
  salesStart?: Date; salesEnd?: Date; tableSize?: number; rank?: number
} = {}) {
  const kind = o.kind ?? 'PAID'
  return prisma.ticketType.create({
    data: {
      eventId, name: o.name ?? (kind === 'VIP' ? 'VIP' : 'General'), kind, priceCents: o.priceCents ?? (kind === 'FREE' ? 0 : 3000),
      quantity: o.quantity ?? 100, taken: o.taken ?? 0, salesStart: o.salesStart ?? null, salesEnd: o.salesEnd ?? null,
      tableSize: o.tableSize ?? null, rank: o.rank ?? 0,
    },
  })
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Handler = (req: Request, ctx: any) => Promise<Response> | Response

/** Calls a route handler like Next would. */
export async function call(handler: Handler, opts: { method?: string; url?: string; body?: unknown; token?: string | null; headers?: Record<string, string>; params?: Record<string, string> } = {}) {
  const headers: Record<string, string> = { ...(opts.headers ?? {}) }
  if (opts.token) headers.authorization = `Bearer ${opts.token}`
  if (opts.body !== undefined) headers['content-type'] = 'application/json'
  const req = new Request(opts.url ?? 'http://localhost/api/test', {
    method: opts.method ?? (opts.body !== undefined ? 'POST' : 'GET'),
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  })
  const res = await handler(req, { params: opts.params ?? {} })
  const text = await res.text()
  let json: any = null
  try { json = JSON.parse(text) } catch { json = text }
  return { status: res.status, json, headers: res.headers }
}

/** The last email sent to an address (tests capture email instead of sending). */
export function lastEmailTo(to: string) {
  return [...testOutbox].reverse().find(m => m.to.toLowerCase() === to.toLowerCase()) ?? null
}

/** The 6-digit code in the last email to an address. */
export function lastCodeTo(to: string): string {
  const m = lastEmailTo(to)
  const code = m?.subject.match(/\b(\d{6})\b/)?.[1]
  if (!code) throw new Error(`No code emailed to ${to}`)
  return code
}

/** Adds someone to a business's team. */
export async function addMember(vendorId: string, userId: string, role: 'OWNER' | 'MANAGER' | 'STAFF' | 'DOOR', o: { refundLimitCents?: number; canSeeMoney?: boolean } = {}) {
  return prisma.businessMember.create({ data: { vendorId, userId, role, refundLimitCents: o.refundLimitCents ?? null, canSeeMoney: o.canSeeMoney ?? false } })
}

/** Runs fn with PAYMENTS_LIVE on (real-money routes are off by default). */
export async function withPaymentsLive<T>(fn: () => Promise<T>): Promise<T> {
  const before = process.env.PAYMENTS_LIVE
  process.env.PAYMENTS_LIVE = 'true'
  try { return await fn() } finally { process.env.PAYMENTS_LIVE = before }
}

/** The X-Admin-Reason header an admin sends with every change. */
export const reason = (text = 'Checked by phone with the owner') => ({ 'x-admin-reason': encodeURIComponent(text) })

/** Something bookable at a vendor (Spec 3): times every day, places, payment, rule. */
export async function makeBookable(vendorId: string, o: {
  kind?: 'TABLE' | 'EXPERIENCE' | 'RIDE'; times?: string[]; places?: number; countBy?: 'PEOPLE' | 'TABLES'; tableSize?: number
  confirmMode?: 'INSTANT' | 'REQUEST'; payment?: 'FREE' | 'PAY_NOW' | 'DEPOSIT' | 'AT_PLACE'; priceCents?: number; depositBps?: number
  perPerson?: boolean; rule?: 'FLEXIBLE' | 'STANDARD' | 'STRICT'; partyMax?: number; minAheadHours?: number
} = {}) {
  const t = o.times ?? ['12:00', '19:00', '19:30']
  const times = Object.fromEntries(['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].map(d => [d, t]))
  return prisma.bookable.create({
    data: {
      vendorId, kind: o.kind ?? 'EXPERIENCE', name: `Test bookable ${uid()}`, times, placesPerTime: o.places ?? 10,
      countBy: o.countBy ?? 'PEOPLE', tableSize: o.tableSize ?? null, confirmMode: o.confirmMode ?? 'INSTANT',
      payment: o.payment ?? 'FREE', priceCents: o.priceCents ?? 0, depositBps: o.depositBps ?? 0, perPerson: o.perPerson ?? true,
      rule: o.rule ?? 'STANDARD', partyMax: o.partyMax ?? 8, minAheadHours: o.minAheadHours ?? null,
    },
  })
}
