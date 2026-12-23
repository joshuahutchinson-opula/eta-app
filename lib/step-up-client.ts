// lib/step-up-client.ts — "Confirm it's you" before a money action (Spec 6):
// Face ID / fingerprint / passcode through the phone's passkey, or a 6-digit
// email code on a phone without one. Returns the header to send.
'use client'

import { startAuthentication, startRegistration } from '@simplewebauthn/browser'
import { apiJson } from '@/lib/api-client'

export type StepUpPurpose = 'refund_balance' | 'send_ticket' | 'change_contact' | 'close_account' | 'bank_details'

export async function confirmItsYou(purpose: StepUpPurpose): Promise<Record<string, string> | null> {
  const o = await apiJson<{ method: 'passkey' | 'email'; options?: never; challengeToken?: string }>('/api/auth/step-up/options', { body: { purpose } })
  if (o.method === 'passkey' && o.options) {
    try {
      const response = await startAuthentication({ optionsJSON: o.options })
      const v = await apiJson<{ stepUpToken: string }>('/api/auth/step-up/verify', { body: { purpose, challengeToken: o.challengeToken, response } })
      return { 'X-Step-Up': v.stepUpToken }
    } catch {
      // Face ID cancelled or failed: fall back to an email code.
      await apiJson('/api/auth/step-up/options', { body: { purpose, preferEmail: true } })
    }
  }
  const code = window.prompt('We emailed you a 6-digit code. Enter it to confirm it’s you.')
  if (!code) return null
  const v = await apiJson<{ stepUpToken: string }>('/api/auth/step-up/verify', { body: { purpose, code: code.trim() } })
  return { 'X-Step-Up': v.stepUpToken }
}

/** Turns on Face ID / fingerprint for this phone. */
export async function turnOnFaceId(): Promise<void> {
  const o = await apiJson<{ options: never; challengeToken: string }>('/api/auth/passkey/options', { body: {} })
  const response = await startRegistration({ optionsJSON: o.options })
  await apiJson('/api/auth/passkey/register', { body: { challengeToken: o.challengeToken, response } })
}

/** apiJson with extra headers (the step-up). */
export async function apiWith<T = any>(url: string, headers: Record<string, string>, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const { authHeaders } = await import('@/lib/api-client')
  const { responseError } = await import('@/lib/errors')
  const res = await fetch(url, {
    method: init.method ?? 'POST',
    headers: authHeaders({ 'Content-Type': 'application/json', ...headers }),
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  })
  if (!res.ok) throw await responseError(res)
  return res.json().catch(() => ({})) as Promise<T>
}
