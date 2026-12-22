import { describe, expect, it } from 'vitest'
import { allocate, bps, convert, formatCents, parseCents, splitEvenly } from '@/lib/money'

describe('lib/money', () => {
  it('parses typed amounts to whole cents', () => {
    expect(parseCents('30.75')).toBe(3075)
    expect(parseCents('J$4,500')).toBe(450000)
    expect(() => parseCents('1.234')).toThrow()
  })
  it('takes basis points with half-up rounding', () => {
    expect(bps(10000, 500)).toBe(500)
    expect(bps(3075, 500)).toBe(154)
  })
  it('converts USD and JMD at a micro rate', () => {
    expect(convert(10000, 'USD', 'JMD', 157_250_000)).toBe(1_572_500)
    expect(convert(1_572_500, 'JMD', 'USD', 157_250_000)).toBe(10000)
  })
  it('allocates parts that add up exactly', () => {
    for (const total of [1, 99, 1000, 123457]) {
      for (const n of [1, 2, 3, 7]) expect(splitEvenly(total, n).reduce((a, b) => a + b, 0)).toBe(total)
    }
    expect(allocate(1000, [1, 1, 1])).toEqual([334, 333, 333])
  })
  it('formats cents', () => {
    expect(formatCents(4500, 'USD')).toBe('$45')
    expect(formatCents(4550, 'USD')).toBe('$45.50')
    expect(formatCents(450000, 'JMD')).toBe('J$4,500')
  })
})
