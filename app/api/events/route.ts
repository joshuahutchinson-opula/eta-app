// app/api/events/route.ts — promoter events.
// GET ?city=NEGRIL&days=7            → events that haven't ended, starting within the window
// GET ?city=NEGRIL&window=tonight    → All Events filters (tonight|tomorrow|weekend|week)
// GET ?city=NEGRIL&from=YYYY-MM-DD&to=YYYY-MM-DD → events on those Jamaica days (Countdown Home: the trip's dates)
// GET ?ids=a,b                       → specific events (Saved)
// &limit= caps the list. Each event carries its interested count, and the
// partner property that posted it, if one did.
import { NextResponse } from 'next/server'
import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { isCityCode } from '@/lib/regions'
import { EVENT_WINDOWS, windowRange, type EventWindow } from '@/lib/event-windows'
import { jamaicaDayStart } from '@/lib/trip-dates'
import { withViewer } from '@/lib/adult'

export const dynamic = 'force-dynamic'

async function handleGET(request: Request) {
  const params = new URL(request.url).searchParams
  const city = params.get('city')
  const ids = (params.get('ids') ?? '').split(',').map(s => s.trim()).filter(Boolean).slice(0, 100)
  const window = params.get('window') as EventWindow | null
  const days = Math.min(31, Math.max(1, Number(params.get('days')) || 7))
  const limit = Math.min(100, Math.max(1, Number(params.get('limit')) || 40))
  const now = new Date()
  // Still on: hasn't ended, or (no end time) started in the last 6 hours.
  const notOver: Prisma.EventWhereInput = { OR: [{ endAt: { gte: now } }, { endAt: null, startAt: { gte: new Date(now.getTime() - 6 * 3600000) } }] }
  const day = /^\d{4}-\d{2}-\d{2}$/
  const fromDay = params.get('from'), toDay = params.get('to')
  const dates = fromDay && toDay && day.test(fromDay) && day.test(toDay) && fromDay <= toDay
    ? { from: jamaicaDayStart(fromDay), to: new Date(jamaicaDayStart(toDay).getTime() + 86400000) }
    : null
  const range = dates ?? (window && EVENT_WINDOWS.includes(window) ? windowRange(window, now) : null)
  try {
    const events = await prisma.event.findMany({
      where: ids.length
        ? { id: { in: ids }, status: 'LIVE' }
        : {
            status: 'LIVE',
            city: isCityCode(city) ? city : undefined,
            AND: [
              notOver,
              range
                ? { OR: [{ startAt: { gte: range.from, lt: range.to } }, { startAt: { lt: range.from }, OR: [{ endAt: { gt: range.from } }] }] }
                : { startAt: { lte: new Date(now.getTime() + days * 86400000) } }
            ]
          },
      orderBy: { startAt: 'asc' },
      take: limit,
      include: { _count: { select: { interests: true } }, partnerProperty: { select: { code: true, name: true } } }
    })
    return NextResponse.json(events.map(({ _count, ...e }) => ({ ...e, interestedCount: _count.interests })))
  } catch (error) {
    console.error('Error fetching events:', error)
    return NextResponse.json({ error: 'Something went wrong — try again' }, { status: 500 })
  }
}

/** 18+ places and events are listed only to adults (lib/adult.ts). */
export async function GET(request: Request) {
  return withViewer(request, () => handleGET(request))
}
