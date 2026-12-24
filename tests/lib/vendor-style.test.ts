import { describe, expect, it } from 'vitest'
import { CATEGORY_STYLE, catInk, categoryStyle } from '@/lib/vendor-style'

// WCAG relative luminance and contrast ratio.
const rgb = (hex: string) => [0, 2, 4].map(i => parseInt(hex.replace('#', '').slice(i, i + 2), 16))
const lum = (hex: string) => {
  const [r, g, b] = rgb(hex).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4) })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const ratio = (a: string, b: string) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05) }
/** The chip tint: the category colour at 12% (the "1F" alpha) over a light background. */
const tint = (color: string, over: string) => '#' + rgb(color).map((c, i) => Math.round(c * 0x1f / 255 + rgb(over)[i] * (1 - 0x1f / 255)).toString(16).padStart(2, '0')).join('')

describe('lib/vendor-style category text colours', () => {
  for (const [key, s] of Object.entries(CATEGORY_STYLE)) {
    it(`${key}: ink reads at 4.5:1 on white, grey and its own tint`, () => {
      for (const bg of ['#FFFFFF', '#F2F2F7', tint(s.color, '#FFFFFF'), tint(s.color, '#F2F2F7')]) expect(ratio(s.ink, bg)).toBeGreaterThanOrEqual(4.5)
    })
    it(`${key}: inkDark reads at 4.5:1 on the dark web card and black`, () => {
      for (const bg of ['#14120E', '#211E18', '#000000', '#1C1C1E']) expect(ratio(s.inkDark, bg)).toBeGreaterThanOrEqual(4.5)
    })
  }

  it('catInk hands both shades to the cat-ink class as CSS variables', () => {
    const s = categoryStyle('DRINKS')
    expect(catInk(s)).toEqual({ '--cat-ink-l': s.ink, '--cat-ink-d': s.inkDark })
  })

  it('unknown categories fall back to Local, which has both shades', () => {
    const s = categoryStyle('NOPE')
    expect(s.label).toBe('Local')
    expect(s.ink).toMatch(/^#[0-9A-F]{6}$/i)
    expect(s.inkDark).toMatch(/^#[0-9A-F]{6}$/i)
  })
})
