// POST { purpose } → how to confirm it's you for a money action:
//   { method: "passkey", options, challengeToken } (Face ID / fingerprint / passcode)
//   { method: "email" } after sending a code (phones without a passkey)
import { NextResponse } from 'next/server'
import { requireUser } from '@/lib/auth-server'
import { sendStepUpCode, STEP_UP_PURPOSES, stepUpOptions, type StepUpPurpose } from '@/lib/step-up'
import { parseBody, z } from '@/lib/validate'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  const auth = await requireUser(request)
  if (!auth.ok) return auth.response
  const parsed = await parseBody(request, z.object({ purpose: z.enum(STEP_UP_PURPOSES as [StepUpPurpose, ...StepUpPurpose[]]), preferEmail: z.boolean().optional() }))
  if (!parsed.ok) return parsed.response
  const opts = parsed.data.preferEmail ? { method: 'email' as const } : await stepUpOptions(auth.user.id, parsed.data.purpose)
  if (opts.method === 'email') await sendStepUpCode(auth.user)
  return NextResponse.json(opts)
}
