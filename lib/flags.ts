// lib/flags.ts — launch switches read from the environment (server only).
//   PAYMENTS_LIVE  "true"/"1" once real payment rails exist. Off by default:
//                  every paid button stays visible but disabled ("Coming soon")
//                  and the paid APIs refuse with code COMING_SOON.
//   EMAIL_API_KEY  set once email sending is set up. Until then, actions that
//                  need a verified email (reserve, stories, reviews, moments,
//                  secret spots…) and forgot-password are "Coming soon".
// The client reads both through GET /api/config (lib/flags-client.ts), so
// everything switches on by itself once the env var is set.
import { NextResponse } from 'next/server'

export interface Flags { paymentsLive: boolean; emailLive: boolean }

export function paymentsLive(): boolean {
  return /^(1|true|yes|on)$/i.test(process.env.PAYMENTS_LIVE ?? '')
}

export function emailLive(): boolean {
  return Boolean(process.env.EMAIL_API_KEY)
}

export function flags(): Flags {
  return { paymentsLive: paymentsLive(), emailLive: emailLive() }
}

/** The answer a switched-off feature gives. */
export function comingSoon(): NextResponse {
  return NextResponse.json({ error: 'Coming soon', code: 'COMING_SOON' }, { status: 403 })
}
