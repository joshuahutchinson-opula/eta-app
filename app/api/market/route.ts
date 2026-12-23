// GET ?city=NEGRIL — the Market tab for a town (lib/market.ts): every
// section's vendors, deals, dishes, local favourites, open-late hours and stays.
import { NextResponse } from 'next/server'
import { parseCity } from '@/lib/regions'
import { marketFor } from '@/lib/market'
import { withViewer } from '@/lib/adult'

export const dynamic = 'force-dynamic'

async function handleGET(request: Request) {
  const city = parseCity(new URL(request.url).searchParams.get('city'))
  try {
    return NextResponse.json(await marketFor(city))
  } catch (error) {
    console.error('Error building market:', error)
    return NextResponse.json({ error: 'Something went wrong — try again' }, { status: 500 })
  }
}

/** 18+ places and events are listed only to adults (lib/adult.ts). */
export async function GET(request: Request) {
  return withViewer(request, () => handleGET(request))
}
