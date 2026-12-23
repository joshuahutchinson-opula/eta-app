// lib/wallet-route.ts — turns wallet errors into API answers.
import { NextResponse } from 'next/server'
import { TopUpError } from '@/lib/wallet'
import { WalletError } from '@/lib/wallet-pay'
import { bizError } from '@/lib/biz-route'

export function walletFail(e: unknown): NextResponse {
  if (e instanceof TopUpError) return NextResponse.json({ error: e.message, code: e.code }, { status: e.status })
  if (e instanceof WalletError) return NextResponse.json({ error: e.message, code: e.shortCents > 0 ? 'WALLET_SHORT' : 'WALLET', shortCents: e.shortCents }, { status: 402 })
  try { return bizError(e) } catch { /* unknown */ }
  console.error('Wallet request failed:', e)
  return NextResponse.json({ error: 'Something went wrong — try again' }, { status: 500 })
}
