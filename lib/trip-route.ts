// lib/trip-route.ts — turning trip and booking errors into responses for
// the /api/travel-trips routes.
import { NextResponse } from 'next/server'
import { TripError } from '@/lib/trip'
import { BookingError } from '@/lib/booking'

export function tripFail(error: unknown) {
  if (error instanceof TripError || error instanceof BookingError) return NextResponse.json({ error: error.message, code: error.code, ...error.extra }, { status: error.status })
  console.error('Trip failed:', error)
  return NextResponse.json({ error: 'Something went wrong — try again' }, { status: 500 })
}
