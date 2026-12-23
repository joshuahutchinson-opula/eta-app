// lib/experience-generator.ts — smart packages: builds multi-stop options
// from the real vendors and photo spots at request time. They replace Plan
// My Day.
//
// Labels drive packages (Spec 7): only businesses with labels are put in
// them; a business fills a stop through any of its labels (a beach bar that
// is also street food and nightlife) but appears once per package; its best
// times of day and how long a visit takes shape where it goes. lib/packages.ts
// books a package: one booking per bookable stop.
//
// Rule-based: survey answers (moods, time budget, crew, budget tier, occasion,
// city, transport preference) turn into a score for every candidate stop; a
// route is grown one stop at a time by weighted random choice, favoring nearby,
// well-matched places and varying categories, so the same answers give a fresh
// set of options on each run. Travel between stops is timed with OSRM (see
// lib/routing.ts), falling back to a straight-line estimate.
//
// Every stop has to make sense at the time you'd get there:
//  · vendors must be open at the stop's arrival time (their listed hours);
//    one with no hours listed is fine by day but skipped for night plans;
//  · water and outdoor activities (beaches, boats, snorkelling, outdoor
//    activities, photo spots) only happen in daylight;
//  · essentials (pharmacies, groceries, phone top-up…) are never a stop.

import { prisma } from '@/lib/prisma'
import { legBetween, haversineKm, MAX_WALK_KM, type TransportMode } from '@/lib/routing'
import { priceTier } from '@/lib/vendor-style'
import type { CityCode } from '@/lib/regions'
import { ICON_FALLBACK, MOOD_PROFILES, type Category, type MoodProfile } from '@/lib/mood-profiles'
import { DAYS, parseHours, type Hours } from '@/lib/hours'
import { sunInfo } from '@/lib/daypart'
import { townFor } from '@/lib/regions'
import { SECTION_TAGS } from '@/lib/market-tags'

export type TimeBudget = '2hr' | 'half' | 'full' | 'night'

export interface GeneratorInput {
  /** Mood ids or names from the planner (usually one). */
  moods: string[]
  time: TimeBudget
  crewSize: number
  /** 1-4, matching the $ tiers. Omit for no cap. */
  budget?: number
  occasion?: string
  city?: CityCode
  transport?: 'drive' | 'walk' | 'handled'
  /** "Plan around it": every route starts at this place. */
  anchor?: { type: 'vendor' | 'photospot'; id: string }
}

export interface GeneratedStop {
  order: number
  type: 'vendor' | 'photospot'
  id: string
  name: string
  category: string | null
  image: string | null
  neighborhood: string | null
  lat: number
  lng: number
  /** B.O.N member. */
  isPremium: boolean
  /** Cook shop, jerk centre or street food (Vendor.localSpot). */
  localSpot: boolean
  plannedDuration: number
  /** "7:30 pm" — when you'd arrive if the route starts on time. */
  arrival: string
  /** The same as 24-hour HH:MM (Jamaica), for booking the stop. */
  time: string
  /** The business's labels (vendors). */
  labels: string[]
  transportModeToNext: TransportMode | null
  transportDurationToNext: number | null
}

/** Same shape the Experiences results screen renders. */
export interface GeneratedBundle {
  id: string
  title: string
  moodTags: string[]
  meta: string
  /** Estimated per person, USD. */
  price: number
  pts: number
  hero: string
  city: CityCode
  totalMinutes: number
  stops: GeneratedStop[]
  /** Whether travel times came from OSRM or the straight-line fallback. */
  routing: 'osrm' | 'estimate' | 'mixed'
  /** Timed to finish around sunset. */
  sunset: boolean
}

const OCCASION_BOOST: Record<string, Partial<Record<Category, number>> & { spots?: number; tier?: number }> = {
  date: { FOOD: 1.5, DRINKS: 1.3, spots: 1.3, tier: 1 },
  anniversary: { FOOD: 1.6, DRINKS: 1.3, spots: 1.4, tier: 1 },
  birthday: { DRINKS: 1.6, FOOD: 1.3 },
  celebration: { DRINKS: 1.6, FOOD: 1.3 },
  family: { BEACH: 1.6, ACTIVITY: 1.4, DRINKS: 0.4 },
  solo: { OTHER: 1.5, ACTIVITY: 1.3, spots: 1.3 },
  friends: { DRINKS: 1.3, ACTIVITY: 1.3 }
}

const TIME_PLAN: Record<TimeBudget, { stops: [number, number]; minutes: number; startHour: number }> = {
  '2hr': { stops: [2, 2], minutes: 180, startHour: -1 },
  half: { stops: [3, 3], minutes: 300, startHour: 10 },
  full: { stops: [4, 5], minutes: 540, startHour: 9 },
  night: { stops: [3, 4], minutes: 360, startHour: 19 }
}

const DEFAULT_MINUTES: Record<string, number> = { FOOD: 75, DRINKS: 60, ACTIVITY: 120, WELLNESS: 90, BEACH: 120, OTHER: 45, SPOT: 30 }

// Rough per-person spend by $ tier — used for the estimate, not charged.
const TIER_SPEND: Record<string, [number, number, number, number]> = {
  FOOD: [12, 25, 45, 80], DRINKS: [10, 18, 30, 50], ACTIVITY: [30, 60, 100, 160],
  WELLNESS: [40, 80, 120, 180], BEACH: [10, 20, 40, 60], OTHER: [10, 20, 30, 40]
}

// Same points a Discovery awards: vendor 50, photo spot 30.
const POINTS = { vendor: 50, photospot: 30 }

interface Candidate {
  type: 'vendor' | 'photospot'
  id: string
  name: string
  category: Category | null
  image: string | null
  neighborhood: string | null
  lat: number
  lng: number
  tier: number
  score: number
  isPremium: boolean
  localSpot: boolean
  /** Listed opening hours (vendors); null = not listed. */
  hours: Hours | null
  /** Water or outdoor: daylight only. */
  outdoor: boolean
  /** Photo spots best at sunset / golden hour (a little after sunset is fine). */
  dusk: boolean
  labels: string[]
  /** morning | afternoon | evening | late; empty = any time it's open. */
  bestTimes: string[]
  visitMinutes: number | null
}

// What each label can stand in for in a package.
const LABEL_CATEGORY: Record<string, Category> = {
  street_food: 'FOOD', 'street food': 'FOOD', sit_down: 'FOOD', 'sit-down': 'FOOD', 'sit down': 'FOOD', cafe: 'FOOD', restaurant: 'FOOD', food: 'FOOD',
  nightlife: 'DRINKS', bar: 'DRINKS', drinks: 'DRINKS', rum: 'DRINKS',
  activity: 'ACTIVITY', tour: 'ACTIVITY', adventure: 'ACTIVITY', water: 'ACTIVITY',
  craft: 'OTHER', market: 'OTHER', shopping: 'OTHER', culture: 'OTHER', art: 'OTHER',
  beach: 'BEACH', wellness: 'WELLNESS', spa: 'WELLNESS', yoga: 'WELLNESS',
}
export const labelCategory = (label: string): Category | null => LABEL_CATEGORY[label.toLowerCase()] ?? null

// A business's best times of day, in minutes from midnight (late runs past it).
const BEST_TIME: Record<string, [number, number]> = { morning: [300, 720], afternoon: [720, 1020], evening: [1020, 1260], late: [1260, 1740] }
export function inBestTime(bestTimes: string[], minute: number): boolean {
  if (!bestTimes.length) return true
  const m = ((minute % 1440) + 1440) % 1440
  return bestTimes.some(b => { const w = BEST_TIME[b]; return w ? (m >= w[0] && m < w[1]) || (m + 1440 >= w[0] && m + 1440 < w[1]) : true })
}

/** Where a plan's clock stands: minutes from today's Jamaica midnight (past 1440 = tomorrow). */
interface PlanClock { today: number; sunrise: number; sunset: number; night: boolean }

const WATER_OUTDOOR = /snorkel|scuba|\bdive|diving|boat|kayak|paddle|swim|parasail|jet ?ski|catamaran|sail|raft|surf|fishing|glass.?bottom|zip.?line|hike|horse|waterfall|river|lagoon|cliff jump/i
const ESSENTIAL_NAME = /pharmac|drug ?store|supermarket|grocer|mini.?mart|wholesale|top.?up|digicel|\bflow\b|hardware|\bbank\b|\batm\b|gas station|petrol/i
const ESSENTIAL_TAGS: readonly string[] = SECTION_TAGS.essentials

const toMin = (hhmm: string) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + (m || 0) }

/** Open at that minute of that weekday (ranges past midnight spill into the next day)? */
function openAt(hours: Hours, day: number, minute: number): boolean {
  for (const [a, b] of hours[DAYS[((day % 7) + 7) % 7]] ?? []) {
    const start = toMin(a)
    let end = toMin(b)
    if (end <= start) end += 1440
    if (minute >= start && minute < end) return true
  }
  for (const [a, b] of hours[DAYS[(((day - 1) % 7) + 7) % 7]] ?? []) {
    if (toMin(b) <= toMin(a) && minute < toMin(b)) return true
  }
  return false
}

const jmMinutes = (d: Date) => { const local = new Date(d.getTime() - 5 * 3600000); return local.getUTCHours() * 60 + local.getUTCMinutes() }

function planClock(input: GeneratorInput): PlanClock {
  const town = townFor(input.city ?? 'NEGRIL')
  const sun = sunInfo(town.lat, town.lng)
  const today = new Date(Date.now() - 5 * 3600000).getUTCDay()
  return { today, sunrise: jmMinutes(sun.sunrise), sunset: jmMinutes(sun.sunset), night: input.time === 'night' }
}

/** Does this stop work if you arrive at `at` (minutes from today's midnight)? */
function fitsAt(c: Candidate, at: number, clock: PlanClock): boolean {
  const day = clock.today + Math.floor(at / 1440)
  const minute = ((at % 1440) + 1440) % 1440
  if (c.type === 'vendor') {
    if (c.hours ? !openAt(c.hours, day, minute) : clock.night) return false
    if (!inBestTime(c.bestTimes, minute)) return false
  }
  if (c.outdoor) {
    const lateOk = c.dusk ? 20 : 0
    if (at >= 1440 || minute < clock.sunrise || minute > clock.sunset + lateOk) return false
  }
  return true
}

/** Rough minutes between stops, for checking hours while the route grows (the real legs come later). */
function travelEstimate(km: number, walk: boolean): number {
  return walk ? Math.round(km * 12) : Math.round(5 + km * 3)
}

function stopMinutes(c: Candidate): number {
  if (c.visitMinutes) return c.visitMinutes
  return DEFAULT_MINUTES[c.type === 'photospot' ? 'SPOT' : c.category ?? 'OTHER']
}

/** When the plan starts, in minutes from today's midnight. */
function planStart(input: GeneratorInput, profiles: MoodProfile[]): number {
  const plan = TIME_PLAN[input.time]
  // Sunset moods on short plans are timed to finish around sunset (~6:45 pm in Negril).
  if (profiles.some(p => p.spotTimes?.includes('Sunset')) && (input.time === '2hr' || input.time === 'half')) return 18 * 60 + 45 - plan.minutes
  return plan.startHour >= 0 ? plan.startHour * 60 : Math.ceil((jamaicaNowMinutes() + 30) / 15) * 15
}

function weightedPick<T>(items: T[], weight: (t: T) => number): T | null {
  const weights = items.map(i => Math.max(0, weight(i)))
  const total = weights.reduce((a, b) => a + b, 0)
  if (total <= 0) return null
  let r = Math.random() * total
  for (let i = 0; i < items.length; i++) {
    r -= weights[i]
    if (r <= 0) return items[i]
  }
  return items[items.length - 1]
}

function clockLabel(minutesFromMidnight: number): string {
  const m = ((Math.round(minutesFromMidnight / 5) * 5) % 1440 + 1440) % 1440
  const h = Math.floor(m / 60)
  const mm = m % 60
  return `${h % 12 === 0 ? 12 : h % 12}:${String(mm).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`
}

/** Minutes from midnight as 24-hour HH:MM, rounded to 5 minutes. */
function hhmm(minutesFromMidnight: number): string {
  const m = ((Math.round(minutesFromMidnight / 5) * 5) % 1440 + 1440) % 1440
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
}

function jamaicaNowMinutes(): number {
  const parts = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: 'numeric', hour12: false, timeZone: 'America/Jamaica' }).formatToParts(new Date())
  const h = Number(parts.find(p => p.type === 'hour')?.value ?? 12) % 24
  const m = Number(parts.find(p => p.type === 'minute')?.value ?? 0)
  return h * 60 + m
}

async function loadCandidates(input: GeneratorInput, profiles: MoodProfile[]) {
  const city = input.city ?? 'NEGRIL'
  const [vendors, spots] = await Promise.all([
    prisma.vendor.findMany({
      // A business without labels isn't put in packages (Spec 7); only live ones are.
      where: { city, visibleInMarketplace: true, visibleOnMap: true, isTransport: false, state: 'LIVE', labels: { isEmpty: false }, category: { notIn: ['TRANSPORT', 'ACCOMMODATION'] } },
      select: { id: true, name: true, category: true, description: true, neighborhood: true, images: true, lat: true, lng: true, priceRange: true, isPremium: true, localSpot: true, live: true, indoor: true, hours: true, marketTags: true, labels: true, bestTimes: true, visitMinutes: true, closedOn: true, reviews: { select: { rating: true } } }
    }),
    // Only spots with real media — the curated set, not placeholder rows.
    prisma.photoSpot.findMany({ where: { city, gallery: { isEmpty: false } }, select: { id: true, name: true, description: true, officialPhoto: true, bestTime: true, lat: true, lng: true } })
  ])

  const occasion = OCCASION_BOOST[(input.occasion ?? '').toLowerCase()] ?? {}
  const night = input.time === 'night'
  const keywords = profiles.flatMap(p => p.keywords)
  const tierBias = profiles.reduce((b, p) => b + (p.tierBias ?? 0), 0) + (occasion.tier ?? 0)

  // Essentials are errands, not stops on a day out.
  const today = new Date(Date.now() - 5 * 3600000).toISOString().slice(0, 10)
  const outings = vendors.filter(v => !v.marketTags.some(tag => ESSENTIAL_TAGS.includes(tag)) && !ESSENTIAL_NAME.test(v.name) && v.closedOn !== today)
  const vendorCands: Candidate[] = outings.map(v => {
    // Any of its labels can fill a stop: it counts as the one the guest's moods want most.
    const cats = Array.from(new Set(v.labels.map(labelCategory).filter((c): c is Category => Boolean(c))))
    const options = cats.length ? cats : [v.category as Category]
    const fit = (c: Category) => profiles.reduce((s, p) => s + (p.categories[c] ?? 0), 0)
    const cat = options.reduce((best, c) => (fit(c) > fit(best) ? c : best), options[0])
    let score = fit(cat)
    const labelText = v.labels.join(' ').toLowerCase()
    if (score === 0) score = 0.15 // off-mood places stay possible, just unlikely
    const text = `${v.name} ${v.description} ${labelText}`.toLowerCase()
    const hits = keywords.filter(k => text.includes(k)).length
    score *= 1 + Math.min(hits, 3) * 0.4
    const ratings = v.reviews.map(r => r.rating)
    if (ratings.length) score *= 1 + ((ratings.reduce((a, b) => a + b, 0) / ratings.length) - 3) * 0.15
    if (v.isPremium) score *= 1.2
    if (v.live) score *= 1.15
    score *= (occasion as Record<string, number>)[cat] ?? 1
    const tier = priceTier(v.priceRange)
    if (tierBias > 0) score *= 1 + (tier - 2) * 0.25
    if (tierBias < 0) score *= 1 + (2 - tier) * 0.3
    if (night && (cat === 'BEACH' || cat === 'WELLNESS' || cat === 'ACTIVITY')) score *= 0.2
    const outdoor = cat === 'BEACH' || (cat === 'ACTIVITY' && !v.indoor) || (!v.indoor && WATER_OUTDOOR.test(`${v.name} ${v.description}`))
    return { type: 'vendor', id: v.id, name: v.name, category: cat, image: v.images[0] ?? null, neighborhood: v.neighborhood, lat: v.lat, lng: v.lng, tier, score, isPremium: v.isPremium, localSpot: v.localSpot, hours: parseHours(v.hours), outdoor, dusk: false, labels: v.labels, bestTimes: v.bestTimes, visitMinutes: v.visitMinutes }
  })

  const spotWeight = profiles.reduce((s, p) => s + p.spots, 0) / Math.max(1, profiles.length) * (occasion.spots ?? 1)
  const spotTimes = profiles.flatMap(p => p.spotTimes ?? [])
  const spotCands: Candidate[] = spotWeight <= 0 ? [] : spots.map(s => {
    let score = spotWeight
    if (spotTimes.length && spotTimes.includes(s.bestTime)) score *= 1.6
    if (night && !['Sunset', 'Golden Hour'].includes(s.bestTime)) score = 0
    return { type: 'photospot', id: s.id, name: s.name, category: null, image: s.officialPhoto, neighborhood: null, lat: s.lat, lng: s.lng, tier: 1, score, isPremium: false, localSpot: false, hours: null, outdoor: true, dusk: ['Sunset', 'Golden Hour'].includes(s.bestTime), labels: [], bestTimes: [], visitMinutes: null }
  })

  // Budget: drop places above the tier cap, unless that leaves too few to route.
  let pool = [...vendorCands, ...spotCands].filter(c => c.score > 0)
  if (input.budget) {
    const capped = pool.filter(c => c.type === 'photospot' || c.tier <= input.budget!)
    if (capped.filter(c => c.type === 'vendor').length >= 4) pool = capped
  }
  return pool
}

/** The "Plan around it" place, even when it's off-mood or wouldn't otherwise be a candidate. */
async function loadAnchor(input: GeneratorInput, pool: Candidate[]): Promise<Candidate | null> {
  const a = input.anchor
  if (!a) return null
  const inPool = pool.find(c => c.type === a.type && c.id === a.id)
  if (inPool) return inPool
  // The traveler picked it, so it isn't ruled out by hours or daylight.
  if (a.type === 'vendor') {
    const v = await prisma.vendor.findUnique({ where: { id: a.id }, select: { id: true, name: true, category: true, neighborhood: true, images: true, lat: true, lng: true, priceRange: true, isPremium: true, localSpot: true, labels: true, visitMinutes: true } })
    return v ? { type: 'vendor', id: v.id, name: v.name, category: v.category as Category, image: v.images[0] ?? null, neighborhood: v.neighborhood, lat: v.lat, lng: v.lng, tier: priceTier(v.priceRange), score: 1, isPremium: v.isPremium, localSpot: v.localSpot, hours: null, outdoor: false, dusk: false, labels: v.labels, bestTimes: [], visitMinutes: v.visitMinutes } : null
  }
  const s = await prisma.photoSpot.findUnique({ where: { id: a.id }, select: { id: true, name: true, officialPhoto: true, lat: true, lng: true } })
  return s ? { type: 'photospot', id: s.id, name: s.name, category: null, image: s.officialPhoto, neighborhood: null, lat: s.lat, lng: s.lng, tier: 1, score: 1, isPremium: false, localSpot: false, hours: null, outdoor: false, dusk: false, labels: [], bestTimes: [], visitMinutes: null } : null
}

/** Grow one route by weighted random choice; `used` damps places earlier options already picked. */
function assembleRoute(pool: Candidate[], input: GeneratorInput, used: Map<string, number>, usedStarts: Set<string>, repeatPenalty: number, anchor: Candidate | null, clock: PlanClock, startAt: number): Candidate[] | null {
  const plan = TIME_PLAN[input.time]
  const target = plan.stops[0] + Math.floor(Math.random() * (plan.stops[1] - plan.stops[0] + 1))
  const walk = input.transport === 'walk'
  const damp = (c: Candidate) => Math.pow(0.25, used.get(c.id) ?? 0)

  const start = anchor ?? weightedPick(pool.filter(c => fitsAt(c, startAt, clock)), c => c.score * damp(c) * (usedStarts.has(c.id) ? 0.05 : 1))
  if (!start) return null
  const route = [start]
  // Rough arrival time at the next stop, so only places open (and lit) then are picked.
  let at = startAt + stopMinutes(start)
  const maxSpots = Math.max(1, Math.floor(target / 2))

  while (route.length < target) {
    const last = route[route.length - 1]
    const spotsSoFar = route.filter(r => r.type === 'photospot').length
    const hasEat = route.some(r => r.category === 'FOOD' || r.category === 'DRINKS')
    const lastPick = route.length === target - 1
    let options = pool.filter(c => !route.some(r => r.id === c.id) && fitsAt(c, at + travelEstimate(haversineKm(last, c), walk), clock))
    if (spotsSoFar >= maxSpots) options = options.filter(c => c.type !== 'photospot')
    // Half and full days always include somewhere to eat or drink.
    if (lastPick && !hasEat && input.time !== '2hr') {
      const eat = options.filter(c => c.category === 'FOOD' || c.category === 'DRINKS')
      if (eat.length) options = eat
    }
    const next = weightedPick(options, c => {
      const km = haversineKm(last, c)
      if (km > 25) return 0
      let w = c.score * damp(c) / Math.pow(1 + km, 1.5)
      if (walk && km > MAX_WALK_KM) w *= 0.05
      // Vary the day: each earlier stop of the same category makes another less likely.
      if (c.category) w *= Math.pow(repeatPenalty, route.filter(r => r.category === c.category).length)
      if (c.type === 'photospot' && last.type === 'photospot') w *= 0.3
      return w
    })
    if (!next) break
    at += travelEstimate(haversineKm(last, next), walk) + stopMinutes(next)
    route.push(next)
  }
  return route.length >= 2 ? route : null
}

function isIslandSpot(c: Candidate) {
  return c.type === 'photospot' && /\bcay\b/i.test(c.name)
}

async function toBundle(route: Candidate[], input: GeneratorInput, profiles: MoodProfile[], moodNames: string[]): Promise<{ bundle: GeneratedBundle; arrivals: number[] }> {
  const plan = TIME_PLAN[input.time]
  const legs = await Promise.all(route.slice(0, -1).map((c, i) => {
    const next = route[i + 1]
    const boat = isIslandSpot(c) || isIslandSpot(next)
    return legBetween(c, next, { mode: boat ? 'BOAT' : undefined, preferWalking: input.transport === 'walk' })
  }))

  // Fit time at stops to the budget (travel is fixed), never below 20 minutes a stop.
  const travel = legs.reduce((m, l) => m + l.minutes, 0)
  const wanted = route.map(stopMinutes)
  const room = Math.max(route.length * 20, plan.minutes - travel)
  const scale = Math.min(1.25, room / wanted.reduce((a, b) => a + b, 0))
  const durations = wanted.map(w => Math.max(20, Math.round(w * scale / 5) * 5))

  const chasesSunset = profiles.some(p => p.spotTimes?.includes('Sunset')) && (input.time === '2hr' || input.time === 'half')
  const startAt = planStart(input, profiles)
  let clock = startAt
  const arrivals: number[] = []
  const stops: GeneratedStop[] = route.map((c, i) => {
    arrivals.push(clock)
    const arrival = clockLabel(clock)
    clock += durations[i] + (legs[i]?.minutes ?? 0)
    return {
      order: i,
      type: c.type,
      id: c.id,
      name: c.name,
      category: c.category,
      image: c.image,
      neighborhood: c.neighborhood,
      isPremium: c.isPremium,
      localSpot: c.localSpot,
      lat: c.lat,
      lng: c.lng,
      plannedDuration: durations[i],
      arrival,
      time: hhmm(arrivals[i]),
      labels: c.labels,
      transportModeToNext: legs[i]?.mode ?? null,
      transportDurationToNext: legs[i]?.minutes ?? null
    }
  })

  const crew = Math.max(1, input.crewSize)
  const spend = route.reduce((sum, c) => sum + (c.type === 'vendor' && c.category ? TIER_SPEND[c.category]?.[c.tier - 1] ?? 20 : 0), 0)
  // A taxi seats four; the fare is split across the crew. Boats are per person.
  const cars = Math.ceil(crew / 4)
  const rides = legs.reduce((sum, l) => sum + (l.mode === 'TAXI' && input.transport !== 'drive' ? (8 + l.minutes * 1.2) * cars / crew : l.mode === 'BOAT' ? 25 : 0), 0)
  const totalMinutes = clock - startAt
  const sources = new Set(legs.map(l => l.source))
  const profile = profiles[Math.floor(Math.random() * profiles.length)]
  const hours = totalMinutes / 60
  const area = route[0].neighborhood ?? route[0].name

  const bundle: GeneratedBundle = {
    id: `gen-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    title: profile.titles[Math.floor(Math.random() * profile.titles.length)],
    moodTags: moodNames,
    meta: `${stops.length} stops · ${hours < 1.5 ? `${Math.round(totalMinutes)} min` : `${Math.round(hours * 2) / 2} hrs`} · starts ${stops[0].arrival} near ${area}`,
    price: Math.round(spend + rides),
    pts: route.reduce((p, c) => p + POINTS[c.type], 0),
    hero: route.find(c => c.type === 'photospot' && c.image)?.image ?? route.find(c => c.image)?.image ?? '',
    city: input.city ?? 'NEGRIL',
    totalMinutes,
    stops,
    routing: sources.size === 0 ? 'estimate' : sources.size > 1 ? 'mixed' : (Array.from(sources)[0] as 'osrm' | 'estimate'),
    sunset: chasesSunset
  }
  return { bundle, arrivals }
}

/** Three different route options for the planner's answers. */
export async function generateBundles(input: GeneratorInput, count = 3): Promise<GeneratedBundle[]> {
  const moods = input.moods.length
    ? await prisma.mood.findMany({ where: { OR: [{ id: { in: input.moods } }, { name: { in: input.moods } }] }, select: { name: true, icon: true } })
    : []
  const profiles = moods
    .map(m => MOOD_PROFILES[m.name] ?? MOOD_PROFILES[ICON_FALLBACK[m.icon] ?? ''])
    .filter((p): p is MoodProfile => Boolean(p))
  const active = profiles.length ? profiles : [MOOD_PROFILES['Golden Hour'], MOOD_PROFILES['Street Food Crawl']]
  const moodNames = moods.map(m => m.name)

  const pool = await loadCandidates(input, active)
  const anchor = await loadAnchor(input, pool)
  // A food crawl is meant to be all food; everything else mixes categories.
  const repeatPenalty = active.some(p => (p.categories.FOOD ?? 0) >= 4) ? 0.9 : 0.35
  const clock = planClock(input)
  const startAt = planStart(input, active)
  const used = new Map<string, number>()
  const usedStarts = new Set<string>()
  const routes: Candidate[][] = []
  const seen = new Set<string>()
  for (let attempt = 0; attempt < count * 4 && routes.length < count; attempt++) {
    const route = assembleRoute(pool, input, used, usedStarts, repeatPenalty, anchor, clock, startAt)
    if (!route) continue
    // Anchored routes share their start, so tell them apart by the rest.
    const key = route.slice(anchor ? 1 : 0).map(r => r.id).sort().join('|')
    if (seen.has(key)) continue
    seen.add(key)
    routes.push(route)
    usedStarts.add(route[0].id)
    for (const r of route) used.set(r.id, (used.get(r.id) ?? 0) + 1)
  }
  // Check again with the real travel times: drop an option with a stop that'd be closed (or dark) on arrival.
  const built = await Promise.all(routes.map(async r => ({ r, ...(await toBundle(r, input, active, moodNames)) })))
  const bundles = built
    .filter(({ r, arrivals }) => r.every((c, i) => c === anchor || fitsAt(c, arrivals[i], clock)))
    .map(x => x.bundle)
  // Options sit side by side, so give each its own title while the moods have spares.
  const spare = active.flatMap(p => p.titles)
  const taken = new Set<string>()
  for (const b of bundles) {
    if (taken.has(b.title)) b.title = spare.find(x => !taken.has(x)) ?? b.title
    taken.add(b.title)
  }
  return bundles
}
