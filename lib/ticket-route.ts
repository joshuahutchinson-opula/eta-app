// lib/ticket-route.ts — turning ticket errors into responses (Spec 5 routes).
import { NextResponse } from 'next/server'
import { TicketError } from '@/lib/event-tickets'

export function ticketFail(error: unknown) {
  if (error instanceof TicketError) return NextResponse.json({ error: error.message, code: error.code, ...error.extra }, { status: error.status })
  console.error('Ticket action failed:', error)
  return NextResponse.json({ error: 'Something went wrong — try again' }, { status: 500 })
}
