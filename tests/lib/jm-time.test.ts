import { describe, expect, it } from 'vitest'
import { addJmDays, jmAt, jmDay, jmDayEnd, jmTime, nextJmWeekday } from '@/lib/jm-time'

describe('lib/jm-time', () => {
  it('is UTC-5 with no daylight saving', () => {
    expect(jmAt('2026-12-13', '21:00').toISOString()).toBe('2026-12-14T02:00:00.000Z')
    expect(jmAt('2026-07-13', '21:00').toISOString()).toBe('2026-07-14T02:00:00.000Z')
  })
  it('ends a day at 23:59 Jamaica time', () => {
    expect(jmDayEnd('2026-12-16').toISOString()).toBe('2026-12-17T04:59:00.000Z')
  })
  it('keys instants to Jamaica days', () => {
    expect(jmDay(new Date('2026-12-14T03:00:00Z'))).toBe('2026-12-13')
    expect(jmTime(new Date('2026-12-14T03:00:00Z'))).toBe('22:00')
    expect(addJmDays('2026-12-31', 1)).toBe('2027-01-01')
  })
  it('finds the next Monday', () => {
    expect(nextJmWeekday(1, jmAt('2026-12-22', '10:00'))).toBe('2026-12-28')
  })
})
