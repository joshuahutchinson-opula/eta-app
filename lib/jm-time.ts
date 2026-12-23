// lib/jm-time.ts — every date and time rule in ETA is Jamaica time
// (America/Jamaica, no daylight saving). A Jamaica "day" is a YYYY-MM-DD
// key; it ends at 23:59, which is when trips end and leftovers are refunded.
// Safe on server and client.

export const JM_TZ = 'America/Jamaica'
const HOUR = 3_600_000
const DAY = 86_400_000

const partsFmt = new Intl.DateTimeFormat('en-US', {
  timeZone: JM_TZ, year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23', weekday: 'short',
})

export interface JmParts { year: number; month: number; day: number; hour: number; minute: number; second: number; weekday: number }

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

/** The wall-clock parts of an instant in Jamaica. weekday: 0 = Sunday. */
export function jmParts(at: Date | number = Date.now()): JmParts {
  const p: Record<string, string> = {}
  for (const x of partsFmt.formatToParts(new Date(at))) p[x.type] = x.value
  return {
    year: +p.year, month: +p.month, day: +p.day,
    hour: +p.hour, minute: +p.minute, second: +p.second,
    weekday: WEEKDAYS.indexOf(p.weekday),
  }
}

/** Jamaica's UTC offset at an instant, in ms (−5 h all year today). */
export function jmOffsetMs(at: Date | number = Date.now()): number {
  const p = jmParts(at)
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second)
  return asUtc - Math.floor(new Date(at).getTime() / 1000) * 1000
}

/** The Jamaica day an instant falls on, "YYYY-MM-DD". */
export function jmDay(at: Date | number = Date.now()): string {
  const p = jmParts(at)
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`
}

/** The instant of a Jamaica wall-clock time: jmAt('2026-12-13', '21:00'). */
export function jmAt(day: string, time = '00:00'): Date {
  const [y, m, d] = day.split('-').map(Number)
  const [hh, mm] = time.split(':').map(Number)
  const guess = Date.UTC(y, m - 1, d, hh, mm || 0)
  // Two passes settle the offset even across a (hypothetical) DST change.
  let t = guess - jmOffsetMs(guess)
  t = guess - jmOffsetMs(t)
  return new Date(t)
}

/** When a Jamaica day starts (00:00). */
export function jmDayStart(day: string): Date {
  return jmAt(day, '00:00')
}

/** When a Jamaica day ends: 23:59:00 (Spec 4 trips, Spec 1 leftover refund). */
export function jmDayEnd(day: string): Date {
  return jmAt(day, '23:59')
}

/** Midnight that closes a Jamaica day (the next day's 00:00): bookings close here. */
export function jmMidnightAfter(day: string): Date {
  return jmDayStart(addJmDays(day, 1))
}

export function addJmDays(day: string, n: number): string {
  // Noon avoids any edge of the day when stepping.
  return jmDay(jmAt(day, '12:00').getTime() + n * DAY)
}

/** Whole days from a to b (b − a), both "YYYY-MM-DD". */
export function jmDaysBetween(a: string, b: string): number {
  return Math.round((jmAt(b, '12:00').getTime() - jmAt(a, '12:00').getTime()) / DAY)
}

/** Add calendar months to a Jamaica day, clamping to the month's last day. */
export function addJmMonths(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number)
  const first = new Date(Date.UTC(y, m - 1 + n, 1))
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate()
  return `${first.getUTCFullYear()}-${String(first.getUTCMonth() + 1).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`
}

/** "HH:MM" in Jamaica for an instant. */
export function jmTime(at: Date | number = Date.now()): string {
  const p = jmParts(at)
  return `${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`
}

/** The next Jamaica day (today or later) falling on a weekday (0 = Sunday). */
export function nextJmWeekday(weekday: number, from: Date | number = Date.now(), includeToday = true): string {
  let day = jmDay(from)
  for (let i = 0; i < 8; i++) {
    if ((i > 0 || includeToday) && jmParts(jmAt(day, '12:00')).weekday === weekday) return day
    day = addJmDays(day, 1)
  }
  return day
}

export const hours = (n: number) => n * HOUR
export const minutes = (n: number) => n * 60_000
export const days = (n: number) => n * DAY

/** "Sat Dec 13, 9:00 pm" in Jamaica time. */
export function formatJm(at: Date | number, opts: Intl.DateTimeFormatOptions = { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }): string {
  return new Intl.DateTimeFormat('en-US', { timeZone: JM_TZ, ...opts }).format(new Date(at))
}
