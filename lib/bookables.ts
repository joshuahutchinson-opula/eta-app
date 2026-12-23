// lib/bookables.ts — the vendor's availability (Spec 3): set once in the
// Business App, then touched only for exceptions. A change never touches
// existing bookings; if it would leave a time with more booked than it now
// has places (or remove a booked time), the vendor is warned first and
// confirms.
import type { Bookable, Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { HOLDING, placesFor, weekdayOf } from '@/lib/booking'
import { jmDay, jmTime } from '@/lib/jm-time'

export const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const

export interface BookableInput {
  kind: 'TABLE' | 'EXPERIENCE' | 'RIDE'
  name: string
  /** Weekly times: { mon: ['18:00', '18:30'], … } (Jamaica time). */
  times: Partial<Record<(typeof DAYS)[number], string[]>>
  placesPerTime: number
  countBy?: 'PEOPLE' | 'TABLES'
  tableSize?: number | null
  partyMin?: number
  partyMax?: number
  minAheadHours?: number | null
  maxAheadDays?: number
  durationMinutes?: number
  confirmMode: 'INSTANT' | 'REQUEST'
  payment: 'FREE' | 'PAY_NOW' | 'DEPOSIT' | 'AT_PLACE'
  depositBps?: number
  priceCents?: number
  perPerson?: boolean
  rule?: 'FLEXIBLE' | 'STANDARD' | 'STRICT'
  closedDays?: string[]
  active?: boolean
}

export interface Overbooked { bookingId: string; at: string; places: number; capacity: number }

/** Future bookings that a new set of times and places couldn't hold. */
export async function wouldOverbook(bookableId: string, next: Pick<Bookable, 'times' | 'placesPerTime' | 'closedDays' | 'countBy' | 'tableSize'>, now = new Date()): Promise<Overbooked[]> {
  const rows = await prisma.booking.findMany({ where: { bookableId, status: { in: [...HOLDING] }, date: { gt: now } }, orderBy: { date: 'asc' } })
  const byTime = new Map<string, typeof rows>()
  for (const r of rows) { const k = r.date.toISOString(); byTime.set(k, [...(byTime.get(k) ?? []), r]) }
  const out: Overbooked[] = []
  byTime.forEach((list, at) => {
    const d = new Date(at)
    const day = jmDay(d)
    const offered = !next.closedDays.includes(day) && ((next.times as Record<string, string[]>)[weekdayOf(day)] ?? []).includes(jmTime(d))
    const capacity = offered ? next.placesPerTime : 0
    const taken = list.reduce((s, b) => s + (b.places || placesFor(next, b.partySize)), 0)
    if (taken > capacity) for (const b of list) out.push({ bookingId: b.id, at, places: b.places, capacity })
  })
  return out
}

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/

function clean(input: Partial<BookableInput>): Prisma.BookableUncheckedUpdateInput {
  const times = input.times ? Object.fromEntries(DAYS.map(d => [d, Array.from(new Set((input.times![d] ?? []).filter(t => TIME.test(t)))).sort()])) : undefined
  return {
    ...(input.kind ? { kind: input.kind } : {}), ...(input.name ? { name: input.name.trim() } : {}), ...(times ? { times } : {}),
    ...(input.placesPerTime !== undefined ? { placesPerTime: input.placesPerTime } : {}), ...(input.countBy ? { countBy: input.countBy } : {}),
    ...(input.tableSize !== undefined ? { tableSize: input.tableSize } : {}), ...(input.partyMin !== undefined ? { partyMin: input.partyMin } : {}),
    ...(input.partyMax !== undefined ? { partyMax: input.partyMax } : {}), ...(input.minAheadHours !== undefined ? { minAheadHours: input.minAheadHours } : {}),
    ...(input.maxAheadDays !== undefined ? { maxAheadDays: input.maxAheadDays } : {}), ...(input.durationMinutes !== undefined ? { durationMinutes: input.durationMinutes } : {}),
    ...(input.confirmMode ? { confirmMode: input.confirmMode } : {}), ...(input.payment ? { payment: input.payment } : {}),
    ...(input.depositBps !== undefined ? { depositBps: input.depositBps } : {}), ...(input.priceCents !== undefined ? { priceCents: input.priceCents } : {}),
    ...(input.perPerson !== undefined ? { perPerson: input.perPerson } : {}), ...(input.rule ? { rule: input.rule } : {}),
    ...(input.closedDays ? { closedDays: input.closedDays } : {}), ...(input.active !== undefined ? { active: input.active } : {}),
  }
}

export class OverbookWarning extends Error {
  constructor(public overbooked: Overbooked[]) { super('This change would leave some times with more booked than you have places. Existing bookings stay. Save anyway?') }
}

export async function createBookable(vendorId: string, input: BookableInput) {
  const data = clean(input) as Prisma.BookableUncheckedCreateInput
  return prisma.bookable.create({ data: { ...data, vendorId, kind: input.kind, name: input.name.trim(), times: data.times ?? {}, placesPerTime: input.placesPerTime } })
}

/** Saves a change; warns first (OverbookWarning) unless confirm. Existing bookings always stay. */
export async function updateBookable(vendorId: string, id: string, input: Partial<BookableInput>, confirm = false) {
  const b = await prisma.bookable.findUnique({ where: { id } })
  if (!b || b.vendorId !== vendorId) return null
  const data = clean(input)
  const next = { ...b, ...data } as Bookable
  const over = await wouldOverbook(id, next)
  if (over.length && !confirm) throw new OverbookWarning(over)
  return { bookable: await prisma.bookable.update({ where: { id }, data }), overbooked: over }
}
