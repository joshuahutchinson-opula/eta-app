// scripts/polish-audit.ts — visits every guest, business and website route at
// every width, in English and German (Spanish and French spot-checked), signed
// in as the right demo user, and reports what's broken:
//   clipped        text cut off by its container (not a deliberate ellipsis or line clamp)
//   h-scroll       the page scrolls sideways
//   past-viewport  an element sticks out past the screen edge
//   overlap        in-flow siblings drawn on top of each other
//   label-wraps    a button, chip, tag or tab label breaks onto two lines
//   tap-target     a phone control smaller than 44 × 44 px
//   contrast       text under 4.5:1 against what's behind it
//   image-failed   an image that didn't load
// Output: public/dev-polish/<label>/ (screenshots + polish-report.json, grouped by
// issue type and the component that caused it); /dev/polish shows them.
//
//   npx tsx --env-file=.env scripts/polish-fixture.ts add     (long data first)
//   npx tsx --env-file=.env scripts/polish-audit.ts --label before
//   options: --base http://localhost:3100  --widths 390,1280  --langs en,de  --only /biz  --concurrency 4  --no-shots
//
// Dev only: it creates a session for the demo accounts directly, so it refuses
// to run unless DATABASE_URL is a local database.
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright'
import { PrismaClient } from '@prisma/client'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import jwt from 'jsonwebtoken'

type Role = 'guest' | 'biz' | 'admin' | 'anon'
type IssueType = 'clipped' | 'h-scroll' | 'past-viewport' | 'overlap' | 'label-wraps' | 'tap-target' | 'contrast' | 'image-failed'
interface Found { type: IssueType; component: string; selector: string; text: string; detail?: string }
interface Visit { route: string; role: Role; width: number; lang: string; issues: Found[]; shot: string | null; error?: string }

const ISSUE_TYPES: IssueType[] = ['clipped', 'h-scroll', 'past-viewport', 'overlap', 'label-wraps', 'tap-target', 'contrast', 'image-failed']
const ALL_WIDTHS = [360, 390, 768, 900, 1024, 1280, 1440]
const DEMO = 'cmy1818b70000oi6rlos0680u'
const DEMO_BIZ = 'cmy1818bn0001oi6rs8b5n06r'
const LONG_BIZ = 'polish_v1'

function arg(name: string, fallback?: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`)
  return i > -1 ? process.argv[i + 1] : fallback
}
const BASE = arg('base', 'http://localhost:3100')!
const LABEL = arg('label', 'latest')!
const WIDTHS = (arg('widths') ?? ALL_WIDTHS.join(',')).split(',').map(Number)
const LANGS = (arg('langs') ?? 'en,de').split(',')
const SPOT_LANGS = arg('spot-langs', 'es,fr')!.split(',').filter(Boolean)
const ONLY = arg('only')
const CONCURRENCY = Number(arg('concurrency', '4'))
const SHOTS = !process.argv.includes('--no-shots')
const OUT = join(process.cwd(), 'public', 'dev-polish', LABEL)

function assertLocal() {
  const url = process.env.DATABASE_URL ?? ''
  if (process.env.NODE_ENV === 'production' || !/@(localhost|127\.0\.0\.1)[:/]/.test(url)) {
    console.error('polish-audit: refusing to run, DATABASE_URL is not a local database.')
    process.exit(1)
  }
}

/** A session token for a demo account, the way lib/auth-server signs them (no "new phone" notice). */
async function tokenFor(db: PrismaClient, userId: string): Promise<string> {
  const user = await db.user.findUniqueOrThrow({ where: { id: userId }, select: { id: true, role: true, tokenVersion: true } })
  let session = await db.session.findFirst({ where: { userId, deviceId: 'polish-audit' }, select: { id: true } })
  if (!session) session = await db.session.create({ data: { userId, deviceId: 'polish-audit', device: 'Polish audit', expiresAt: new Date(Date.now() + 30 * 86_400_000) }, select: { id: true } })
  const secret = process.env.JWT_SECRET
  if (!secret) throw new Error('JWT_SECRET is not set')
  return jwt.sign({ userId: user.id, role: user.role, tv: user.tokenVersion, sid: session.id }, secret, { expiresIn: '30d' })
}

async function userJson(token: string): Promise<string> {
  const r = await fetch(`${BASE}/api/auth/verify`, { method: 'POST', headers: { Authorization: `Bearer ${token}` } })
  if (!r.ok) throw new Error(`sign-in check failed: ${r.status}`)
  return JSON.stringify((await r.json()).user)
}

async function routes(db: PrismaClient): Promise<Array<{ route: string; role: Role }>> {
  const first = async <T>(p: Promise<T | null>) => (await p.catch(() => null))
  const exp = await first(db.experience.findFirst({ select: { id: true } }))
  const spot = await first(db.photoSpot.findFirst({ select: { id: true } }))
  const stay = await first(db.accommodation.findFirst({ select: { id: true } }))
  const vendor = await first(db.vendor.findFirst({ where: { visibleInMarketplace: true, id: { not: LONG_BIZ } }, select: { id: true } }))
  const tx = await first(db.transaction.findFirst({ where: { userId: DEMO }, select: { id: true } }))
  const ref = await first(db.user.findUnique({ where: { id: DEMO }, select: { referralCode: true } }))
  const guest: string[] = [
    '/', '/marketplace', '/experiences', '/experiences/browse', `/experiences/${exp?.id}`, `/experiences/${exp?.id}/reviews`, '/events', '/events/polish_e1',
    '/photospot', `/photospot/${spot?.id}`, `/accommodations/${stay?.id}`, `/vendor/${LONG_BIZ}`, `/vendor/${vendor?.id}`, '/vendors', '/explore', '/search', '/search?q=jerk',
    '/stories', '/guides/seven-mile-beach', '/trips', '/trips/polish_t1/plan', '/trip/polish_t1', '/bookings', '/bookings/polish_b1/show', '/bookings/polish_b1/share',
    '/tickets/none', `/receipt/${tx?.id ?? 'none'}`, '/wallet', '/wallet/test-checkout', '/pay', '/pay/split/none', '/rewards', '/rewards/tiers', '/rewards/passport', '/rewards/mine',
    '/rewards/history', '/saved', '/profile', '/notifications', '/safety', '/recap', '/arrival', '/account/privacy', '/account/security', '/account/id-check',
    '/terms', '/privacy', '/policies/cancellation', '/vendor-agreement', '/nope-page'
  ]
  const biz: string[] = ['/biz', '/biz/apply']
  for (const id of [DEMO_BIZ, LONG_BIZ]) {
    biz.push(`/biz/${id}`, `/biz/${id}/calendar`, `/biz/${id}/availability`, `/biz/${id}/bill`, `/biz/${id}/deals`, `/biz/${id}/events`, `/biz/${id}/events/new`,
      `/biz/${id}/listing`, `/biz/${id}/menu`, `/biz/${id}/money`, `/biz/${id}/qr`, `/biz/${id}/settings`, `/biz/${id}/team`)
  }
  biz.push(`/biz/${LONG_BIZ}/calendar/polish_b1`, `/biz/${LONG_BIZ}/events/polish_e1`, `/biz/${LONG_BIZ}/events/polish_e1/door`)
  const anon: string[] = [
    '/web', '/web/best', '/web/best/jerk-chicken-negril', '/web/experiences', `/web/experiences/${exp?.id}`, '/web/explore', '/web/explore/discover', '/web/for-vendors',
    '/web/get-the-app', '/web/guides', '/web/guides/seven-mile-beach', '/web/photo-spots', `/web/photo-spots/${spot?.id}`, '/web/plan', '/web/plan/polish_t1', `/web/vendor/${vendor?.id}`,
    '/login', '/register', '/forgot-password', '/reset-password', '/onboarding', `/r/${ref?.referralCode ?? 'none'}`, '/p/none', '/trips/join/none', '/live/none', '/v/none',
    '/verify-email', '/account/not-me', '/account/data/none', '/recap/none', '/trip/polish_t1/recap'
  ]
  const all = [
    ...guest.map(route => ({ route, role: 'guest' as Role })),
    ...biz.map(route => ({ route, role: 'biz' as Role })),
    { route: '/biz/admin', role: 'admin' as Role },
    ...anon.map(route => ({ route, role: 'anon' as Role }))
  ]
  return ONLY ? all.filter(r => r.route.startsWith(ONLY)) : all
}

/** Runs in the page: every check, with the component (first meaningful class) that caused each issue. */
const CHECKS = () => {
  const W = window.innerWidth
  const phone = W < 900
  const out: Array<{ type: string; component: string; selector: string; text: string; detail?: string }> = []
  const STATE = /^(on|sel|active|open|lift|pad|pad-md|pad-lg|sm|md|lg|xl|main|quiet|outline|plain|gold|dark|danger|block|line|new|ok|bad|due|here|req|grey|rum|has-short|loaded|press|link|wide|ui)$/
  const comp = (el: Element) => {
    for (let e: Element | null = el; e && e !== document.body; e = e.parentElement) {
      const c = Array.from(e.classList).find(k => !STATE.test(k))
      if (c) return '.' + c
    }
    return el.tagName.toLowerCase()
  }
  const sel = (el: Element) => {
    const parts: string[] = []
    for (let e: Element | null = el; e && e !== document.body && parts.length < 4; e = e.parentElement) {
      let s = e.tagName.toLowerCase()
      if (e.id) s += '#' + e.id
      else if (e.classList.length) s += '.' + Array.from(e.classList).slice(0, 2).join('.')
      parts.unshift(s)
    }
    return parts.join(' > ')
  }
  const text = (el: Element) => ((el as HTMLElement).innerText || el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 80)
  const seen = new Set<string>()
  const push = (type: string, el: Element, detail?: string) => {
    const key = type + '|' + sel(el) + '|' + text(el)
    if (seen.has(key)) return
    seen.add(key)
    out.push({ type, component: comp(el), selector: sel(el), text: text(el), detail })
  }
  const cs = (el: Element) => getComputedStyle(el)
  const hiddenMemo = new Map<Element, boolean>()
  const hidden = (el: Element | null): boolean => {
    if (!el || el === document.documentElement) return false
    if (hiddenMemo.has(el)) return hiddenMemo.get(el)!
    const s = cs(el)
    let h = s.display === 'none' || s.visibility === 'hidden' || Number(s.opacity) === 0 || el.getAttribute('aria-hidden') === 'true' || el.hasAttribute('data-polish-ignore') || el.tagName === 'NEXTJS-PORTAL'
    if (!h) h = hidden(el.parentElement)
    hiddenMemo.set(el, h)
    return h
  }
  // Closed drawers and sheets: a fixed box (or something inside one) entirely off screen.
  const offscreenOverlay = (el: Element) => {
    for (let e: Element | null = el; e && e !== document.body; e = e.parentElement) {
      const s = cs(e)
      if (s.position === 'fixed') {
        const r = e.getBoundingClientRect()
        if (r.bottom <= 0 || r.top >= window.innerHeight || r.right <= 0 || r.left >= W) return true
      }
    }
    return false
  }
  const inScroller = (el: Element) => {
    for (let e: Element | null = el.parentElement; e && e !== document.body; e = e.parentElement) {
      const s = cs(e)
      if (/(auto|scroll)/.test(s.overflowX) && (e as HTMLElement).scrollWidth > (e as HTMLElement).clientWidth + 1) return true
    }
    return false
  }
  const animated = (el: Element, stop: Element) => {
    for (let e: Element | null = el; e && e !== stop.parentElement; e = e.parentElement) if (cs(e).animationName !== 'none' || cs(e).transform !== 'none' && e !== stop) return true
    return false
  }
  const els = Array.from(document.body.querySelectorAll('*')).filter(e => !(e instanceof SVGElement) || e.tagName === 'svg')
  const visible = els.filter(e => !hidden(e) && !offscreenOverlay(e))
  const directText = (e: Element) => Array.from(e.childNodes).some(n => n.nodeType === 3 && (n.textContent ?? '').trim().length > 0)

  // clipped: text pushed outside a container that hides overflow
  for (const el of visible) {
    const s = cs(el)
    if (!/(hidden|clip)/.test(s.overflowX + s.overflowY)) continue
    if (el.tagName === 'IMG' || el.tagName === 'VIDEO' || el.tagName === 'svg') continue
    const box = el.getBoundingClientRect()
    if (box.width < 2 || box.height < 2) continue
    if (s.position === 'absolute' && box.width <= 1.5 && box.height <= 1.5) continue // sr-only
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    let n: Node | null
    let count = 0
    while ((n = walker.nextNode()) && count < 300) {
      count++
      const t = (n.textContent ?? '').trim()
      if (!t) continue
      const owner = n.parentElement!
      if (hidden(owner)) continue
      // Screen-reader-only text (a 1 px box with clip) is hidden on purpose.
      let srOnly = false
      for (let e: Element | null = owner; e && e !== el.parentElement; e = e.parentElement) {
        const es = cs(e), eb = e.getBoundingClientRect()
        if (es.position === 'absolute' && eb.width <= 1.5 && eb.height <= 1.5) { srOnly = true; break }
      }
      if (srOnly) continue
      // A deliberate ellipsis or line clamp between the text and this container is fine.
      let deliberate = false
      for (let e: Element | null = owner; e && e !== el.parentElement; e = e.parentElement) {
        const es = cs(e)
        if ((es.textOverflow === 'ellipsis' && /nowrap/.test(es.whiteSpace)) || (es.webkitLineClamp && es.webkitLineClamp !== 'none')) { deliberate = true; break }
        if (e !== el && /(auto|scroll)/.test(es.overflowX + es.overflowY)) { deliberate = true; break }
      }
      if (deliberate || animated(owner, el)) continue
      const range = document.createRange()
      range.selectNodeContents(n)
      for (const r of Array.from(range.getClientRects())) {
        if (r.width < 1) continue
        const out = r.right > box.right + 1.5 || r.left < box.left - 1.5 || r.bottom > box.bottom + 2 || r.top < box.top - 2
        if (out) { push('clipped', owner, `text box ${Math.round(r.width)}×${Math.round(r.height)} outside ${Math.round(box.width)}×${Math.round(box.height)}`); break }
      }
    }
  }

  // h-scroll and past-viewport
  const root = document.scrollingElement as HTMLElement
  if (root.scrollWidth > W + 1) {
    let widest: Element | null = null
    let right = W
    for (const el of visible) {
      if (inScroller(el)) continue
      const r = el.getBoundingClientRect()
      if (r.right > right + 1 && r.width > 0) { right = r.right; widest = el }
    }
    push('h-scroll', widest ?? document.body, `page is ${root.scrollWidth}px wide at ${W}px`)
  }
  for (const el of visible) {
    if (!(directText(el) || ['IMG', 'BUTTON', 'INPUT', 'SELECT', 'TEXTAREA', 'VIDEO'].includes(el.tagName))) continue
    const r = el.getBoundingClientRect()
    if (r.width === 0 || r.height === 0) continue
    if (r.right <= W + 1 && r.left >= -1) continue
    if (inScroller(el)) continue
    // Inside a box that hides overflow and itself sits on screen: not visible past the edge.
    let clippedAway = false
    for (let e: Element | null = el.parentElement; e && e !== document.body; e = e.parentElement) {
      const s = cs(e)
      if (/(hidden|clip)/.test(s.overflowX)) { const b = e.getBoundingClientRect(); if (b.right <= W + 1 && b.left >= -1) { clippedAway = true; break } }
    }
    if (!clippedAway) push('past-viewport', el, `${Math.round(r.left)}…${Math.round(r.right)} at ${W}px`)
  }

  // overlap: in-flow siblings drawn over each other
  for (const parent of visible) {
    if (parent.closest('svg')) continue // shapes inside an icon overlap by design
    // Inside a transformed ancestor (a tilted or scaled carousel card) rectangles are projections, not layout.
    let moved = false
    for (let e: Element | null = parent; e && e !== document.body; e = e.parentElement) if (cs(e).transform !== 'none') { moved = true; break }
    if (moved) continue
    const kids = Array.from(parent.children).filter(k => !hidden(k)) as HTMLElement[]
    if (kids.length < 2 || kids.length > 60) continue
    const flow = kids.filter(k => {
      const s = cs(k)
      // Inline boxes that wrap report a rectangle spanning whole lines, so only block-level boxes are compared.
      return (s.position === 'static' || s.position === 'relative') && s.float === 'none' && s.display !== 'contents' && s.display !== 'inline' && s.transform === 'none'
        && parseFloat(s.marginLeft) >= 0 && parseFloat(s.marginTop) >= 0 && parseFloat(s.marginRight) >= 0 && parseFloat(s.marginBottom) >= 0
    })
    const rects = flow.map(k => k.getBoundingClientRect())
    for (let i = 0; i < flow.length; i++) {
      for (let j = i + 1; j < flow.length; j++) {
        const a = rects[i], b = rects[j]
        if (!a.width || !a.height || !b.width || !b.height) continue
        const w = Math.min(a.right, b.right) - Math.max(a.left, b.left)
        const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)
        if (w > 3 && h > 3) { push('overlap', flow[j], `overlaps ${sel(flow[i])} by ${Math.round(w)}×${Math.round(h)}`); break }
      }
    }
  }

  // label-wraps: a control's label breaking onto two lines
  const controls = visible.filter(e => e.matches('button, a.ui-btn, .ui-btn, .ui-chip, .chip, .btn, .gw-pill, .ui-tag, [role="tab"], .ui-seg > button, .biz-nav, .gw-nav a'))
  for (const c of controls) {
    if (c.matches('.ui-row, [class*="card"], [class*="row"], [class*="tile"], [class*="item"], [class*="slide"]')) continue
    const r = c.getBoundingClientRect()
    if (r.height > 120 || c.querySelector('h1, h2, h3, p, img, li')) continue
    // An option card (a title over a description, each its own block) is not a one-line label.
    const blocks = Array.from(c.querySelectorAll('*')).filter(k => directText(k) && /^(block|flex|grid)$/.test(cs(k).display))
    if (blocks.length >= 2) continue
    const walker = document.createTreeWalker(c, NodeFilter.SHOW_TEXT)
    let n: Node | null
    while ((n = walker.nextNode())) {
      if (!(n.textContent ?? '').trim() || hidden(n.parentElement)) continue
      const range = document.createRange()
      range.selectNodeContents(n)
      const tops = new Set(Array.from(range.getClientRects()).filter(x => x.width > 1).map(x => Math.round(x.top / 4)))
      if (tops.size > 1) { push('label-wraps', c, `${tops.size} lines`); break }
    }
  }

  // tap-target: phone controls under 44 × 44
  if (phone) {
    const taps = visible.filter(e => e.matches('a[href], button, input:not([type="hidden"]), select, textarea, [role="button"], [role="tab"], [role="switch"], [tabindex]:not([tabindex="-1"])'))
    for (const t of taps) {
      if ((t as HTMLButtonElement).disabled || t.getAttribute('aria-disabled') === 'true') continue
      const s = cs(t)
      const r = t.getBoundingClientRect()
      if (!r.width || !r.height) continue
      if (s.display === 'inline' && t.parentElement && text(t.parentElement).length > text(t).length + 12) continue // a link in running text
      const label = t.closest('label')
      const hit = label && label !== t ? label.getBoundingClientRect() : r
      // An invisible tap box drawn by the control's own ::before or ::after (the .tap rule in ui.css) counts.
      let pw = 0, ph = 0
      for (const p of ['::before', '::after']) {
        const ps = getComputedStyle(t, p)
        if (ps.content === 'none' || ps.content === 'normal' || ps.position !== 'absolute') continue
        pw = Math.max(pw, parseFloat(ps.width) || 0); ph = Math.max(ph, parseFloat(ps.height) || 0)
      }
      if (Math.max(hit.width, r.width, pw) < 44 - 0.5 || Math.max(hit.height, r.height, ph) < 44 - 0.5) push('tap-target', t, `${Math.round(r.width)}×${Math.round(r.height)}`)
    }
  }

  // contrast: text under 4.5:1 against its background
  const rgba = (c: string): [number, number, number, number] | null => {
    const m = c.match(/rgba?\(([^)]+)\)/)
    if (!m) return null
    const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number)
    return [p[0], p[1], p[2], p[3] === undefined || Number.isNaN(p[3]) ? 1 : p[3]]
  }
  const lum = ([r, g, b]: number[]) => {
    const f = (v: number) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4) }
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)
  }
  const media = visible.filter(m => ['IMG', 'VIDEO', 'CANVAS', 'IFRAME'].includes(m.tagName) || (cs(m).backgroundImage !== 'none' && !/^linear-gradient\(90deg, var/.test(cs(m).backgroundImage)))
    .map(m => ({ el: m, r: m.getBoundingClientRect() })).filter(m => m.r.width > 24 && m.r.height > 24)
  const blend = (top: number[], bottom: number[]) => [0, 1, 2].map(i => top[i] * top[3] + bottom[i] * (1 - top[3])).concat(1)
  for (const el of visible) {
    // Inactive controls are exempt from the contrast minimum (WCAG 1.4.3).
    if (!directText(el) || el.closest('svg, [disabled], [aria-disabled="true"], .disabled, label:has(input:disabled), .ui-skel')) continue
    const r = el.getBoundingClientRect()
    if (!r.width || !r.height) continue
    const s = cs(el)
    const fg = rgba(s.color)
    if (!fg) continue
    let opacity = 1
    const layers: number[][] = []
    let unknown = false
    for (let e: Element | null = el; e; e = e.parentElement) {
      const es = cs(e)
      opacity *= Number(es.opacity)
      if (es.backgroundImage !== 'none' && !/^linear-gradient\(90deg, var/.test(es.backgroundImage)) { unknown = true; break }
      // A background painted by a ::before / ::after layer (a sliding pill, a shade) can't be read from colours.
      if (e !== el && ['::before', '::after'].some(p => { const ps = getComputedStyle(e!, p); return ps.content !== 'none' && ps.content !== 'normal' && ps.position === 'absolute' && (ps.backgroundImage !== 'none' || (rgba(ps.backgroundColor)?.[3] ?? 0) > 0) })) { unknown = true; break }
      const bg = rgba(es.backgroundColor)
      if (bg && bg[3] > 0) { layers.push(bg); if (bg[3] >= 1) break }
    }
    if (unknown) continue
    // Text drawn over a photo or video (a sibling layer, not an ancestor background) has no single
    // background colour to measure; those shades are checked by eye in the visual pass.
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2
    if (media.some(m => m.el !== el && !el.contains(m.el) && !m.el.contains(el) && cx > m.r.left && cx < m.r.right && cy > m.r.top && cy < m.r.bottom)) continue
    let back = [255, 255, 255, 1]
    for (let i = layers.length - 1; i >= 0; i--) back = blend(layers[i], back)
    const front = blend([fg[0], fg[1], fg[2], fg[3] * opacity], back)
    const l1 = lum(front), l2 = lum(back)
    const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
    if (ratio < 4.5) push('contrast', el, `${ratio.toFixed(2)}:1 (${s.color} on rgb(${back.slice(0, 3).map(Math.round).join(',')}))`)
  }

  // image-failed
  for (const img of Array.from(document.images)) {
    if (hidden(img)) continue
    if (img.complete && img.naturalWidth === 0 && (img.currentSrc || img.src)) push('image-failed', img, (img.currentSrc || img.src).slice(0, 140))
  }
  return out
}

/** In-page test, as source text: is a loading skeleton on screen? */
const SKELETON_SHOWN = `() => Array.from(document.querySelectorAll('.ui-skel, .skeleton-card, .home-skel, [aria-busy="true"]')).some(el => {
    // Only skeletons a visitor can see: not inside a closed sheet or drawer parked off screen.
    if (el.checkVisibility && !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false
    for (let e = el; e; e = e.parentElement) {
      if (getComputedStyle(e).position === 'fixed') { const r = e.getBoundingClientRect(); if (r.bottom <= 0 || r.top >= innerHeight || r.right <= 0 || r.left >= innerWidth) return false }
    }
    const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0
  })`

async function settle(page: Page) {
  await page.waitForLoadState('load', { timeout: 60_000 }).catch(() => {})
  // Let the page's data requests finish (pages that render nothing until their data arrives).
  await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => {})
  // Wait for skeletons to go (or 8 s), then load lazy images by scrolling through.
  await page.waitForFunction(`!(${SKELETON_SHOWN})()`, undefined, { timeout: 8_000 }).catch(() => {})
  await page.evaluate(async () => {
    const step = window.innerHeight
    for (let y = 0; y < Math.min(document.body.scrollHeight, 12_000); y += step) { window.scrollTo(0, y); await new Promise(r => setTimeout(r, 120)) }
    window.scrollTo(0, 0)
  }).catch(() => {})
  await page.waitForTimeout(700)
  // Measure the finished state: fade-ins and slide-ins jump to their end.
  await page.evaluate(() => { for (const a of document.getAnimations()) { try { if (a.effect?.getTiming().iterations !== Infinity) a.finish() } catch {} } }).catch(() => {})
  await page.waitForTimeout(50)
}

async function contextFor(browser: Browser, role: Role, width: number, lang: string, auth: Record<string, { token: string; user: string }>): Promise<BrowserContext> {
  const phone = width < 900
  const ctx = await browser.newContext({ viewport: { width, height: phone ? 844 : 900 }, isMobile: phone, hasTouch: phone, deviceScaleFactor: 1, locale: lang, colorScheme: 'light' })
  await ctx.addCookies([{ name: 'eta_lang', value: lang, url: BASE }])
  const a = role === 'anon' ? null : role === 'admin' ? auth.admin : auth.demo
  // tsx/esbuild wraps named functions in __name(); the page has no such helper.
  await ctx.addInitScript({ content: 'globalThis.__name = globalThis.__name || ((f) => f);' })
  await ctx.addInitScript(([token, user]) => {
    try {
      if (token) { localStorage.setItem('eta_token', token); localStorage.setItem('eta_user', user!) }
      localStorage.setItem('eta_currency', 'JMD')
      localStorage.setItem('eta_onboarded', '1')
    } catch {}
  }, [a?.token ?? null, a?.user ?? null] as const)
  return ctx
}

const slug = (route: string) => (route === '/' ? 'home' : route.replace(/^\//, '').replace(/[^a-z0-9]+/gi, '_')).slice(0, 90)

async function main() {
  assertLocal()
  const db = new PrismaClient()
  const list = await routes(db)
  const adminId = (await db.user.findFirst({ where: { role: 'ADMIN' }, select: { id: true } }))?.id
  const auth: Record<string, { token: string; user: string }> = {}
  const demoToken = await tokenFor(db, DEMO)
  auth.demo = { token: demoToken, user: await userJson(demoToken) }
  if (adminId) { const t = await tokenFor(db, adminId); auth.admin = { token: t, user: await userJson(t) } }
  await db.$disconnect()

  // Jobs: one browser context per (role, width, language). English at every width;
  // German at every width; Spanish and French spot-checked at 390 and 1280.
  type Job = { role: Role; width: number; lang: string; routes: string[] }
  const jobs: Job[] = []
  const roles: Role[] = ['guest', 'biz', 'admin', 'anon']
  for (const lang of [...LANGS, ...SPOT_LANGS]) {
    const spot = SPOT_LANGS.includes(lang) && !LANGS.includes(lang)
    for (const width of spot ? WIDTHS.filter(w => w === 390 || w === 1280) : WIDTHS) {
      for (const role of roles) {
        const rs = list.filter(r => r.role === role).map(r => r.route)
        if (rs.length) jobs.push({ role, width, lang, routes: rs })
      }
    }
  }
  mkdirSync(OUT, { recursive: true })
  const browser = await chromium.launch({ channel: 'chrome', headless: true })
  const visits: Visit[] = []
  let done = 0
  const total = jobs.reduce((n, j) => n + j.routes.length, 0)
  const started = Date.now()

  const runJob = async (job: Job) => {
    const ctx = await contextFor(browser, job.role, job.width, job.lang, auth)
    const page = await ctx.newPage()
    for (const route of job.routes) {
      const v: Visit = { route, role: job.role, width: job.width, lang: job.lang, issues: [], shot: null }
      try {
        await page.goto(BASE + route, { waitUntil: 'domcontentloaded', timeout: 90_000 })
        await settle(page)
        // A page still on skeletons is not measured as clean: give it longer, then record it as a load error.
        const loading = () => page.evaluate(`(${SKELETON_SHOWN})()`) as Promise<boolean>
        if (await loading()) {
          await page.waitForFunction(`!(${SKELETON_SHOWN})()`, undefined, { timeout: 20_000 }).catch(() => {})
          if (await loading()) throw new Error('still loading after 28 s (skeletons on screen)')
          await settle(page)
        }
        const blank = await page.evaluate(() => { const m = document.querySelector('main'); return !!m && !(m as HTMLElement).innerText.trim() && !m.querySelector('img, video, canvas, svg') })
        if (blank) throw new Error('content area empty after loading')
        v.issues = (await page.evaluate(CHECKS)) as Found[]
        // Screenshots: every width in English; 390 and 1280 in the other languages.
        if (SHOTS && (job.lang === 'en' || job.width === 390 || job.width === 1280)) {
          const dir = join(OUT, 'shots', job.lang, String(job.width))
          mkdirSync(dir, { recursive: true })
          const file = join(dir, `${slug(route)}.jpg`)
          await page.screenshot({ path: file, type: 'jpeg', quality: 62, fullPage: true, timeout: 30_000 }).catch(() => page.screenshot({ path: file, type: 'jpeg', quality: 62 }))
          v.shot = `/dev-polish/${LABEL}/shots/${job.lang}/${job.width}/${slug(route)}.jpg`
        }
      } catch (e) {
        v.error = (e as Error).message.slice(0, 200)
      }
      visits.push(v)
      done++
      if (done % 25 === 0) console.log(`polish-audit: ${done}/${total} pages, ${Math.round((Date.now() - started) / 1000)} s`)
    }
    await ctx.close()
  }

  const queue = [...jobs]
  await Promise.all(Array.from({ length: CONCURRENCY }, async () => { for (let j = queue.shift(); j; j = queue.shift()) await runJob(j) }))
  await browser.close()

  // Group by issue type, then by the component that caused it.
  const byType: Record<string, { count: number; byComponent: Record<string, { count: number; routes: string[]; examples: Array<Found & { route: string; width: number; lang: string }> }> }> = {}
  for (const t of ISSUE_TYPES) byType[t] = { count: 0, byComponent: {} }
  for (const v of visits) {
    for (const i of v.issues) {
      const t = byType[i.type]
      t.count++
      const c = (t.byComponent[i.component] ??= { count: 0, routes: [], examples: [] })
      c.count++
      if (!c.routes.includes(v.route)) c.routes.push(v.route)
      if (c.examples.length < 6) c.examples.push({ ...i, route: v.route, width: v.width, lang: v.lang })
    }
  }
  for (const t of ISSUE_TYPES) {
    byType[t].byComponent = Object.fromEntries(Object.entries(byType[t].byComponent).sort((a, b) => b[1].count - a[1].count))
  }
  const report = {
    label: LABEL,
    generatedAt: new Date().toISOString(),
    base: BASE,
    widths: WIDTHS,
    languages: { full: LANGS, spot: SPOT_LANGS },
    pages: visits.length,
    errors: visits.filter(v => v.error).map(v => ({ route: v.route, width: v.width, lang: v.lang, error: v.error })),
    totals: Object.fromEntries(ISSUE_TYPES.map(t => [t, byType[t].count])),
    byType,
    visits: visits.map(v => ({ route: v.route, role: v.role, width: v.width, lang: v.lang, issues: v.issues.length, shot: v.shot, error: v.error }))
  }
  writeFileSync(join(OUT, 'polish-report.json'), JSON.stringify(report, null, 2))
  writeFileSync(join(process.cwd(), 'polish-report.json'), JSON.stringify(report, null, 2))
  console.log(`polish-audit: ${visits.length} pages in ${Math.round((Date.now() - started) / 1000)} s`)
  console.log(JSON.stringify(report.totals))
  if (report.errors.length) console.log(`polish-audit: ${report.errors.length} pages failed to load`)
}

main().catch(e => { console.error(e); process.exit(1) })
