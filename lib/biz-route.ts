// lib/biz-route.ts — shared bits for /api/biz/* route handlers.
import { TicketError } from '@/lib/event-tickets'
import { NextResponse } from 'next/server'
import { BizError } from '@/lib/biz'
import { AdminError } from '@/lib/admin'
import { PayCodeError } from '@/lib/biz-pay'
import { WalletError } from '@/lib/wallet-pay'

/** Turns a known business error into its response; rethrows anything else. */
export function bizError(e: unknown): NextResponse {
  if (e instanceof BizError || e instanceof AdminError) return NextResponse.json({ error: e.message, code: e.code }, { status: e.status })
  if (e instanceof PayCodeError) return NextResponse.json({ error: e.message, code: e.code }, { status: e.code === 'EXPIRED' ? 410 : 409 })
  if (e instanceof WalletError) return NextResponse.json({ error: e.message, code: 'WALLET' }, { status: 402 })
  if (e instanceof TicketError) return NextResponse.json({ error: e.message, code: e.code, ...e.extra }, { status: e.status })
  throw e
}
