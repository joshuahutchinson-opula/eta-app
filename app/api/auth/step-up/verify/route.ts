// POST { purpose, challengeToken, response } (passkey) or { purpose, code }
// (email) → { stepUpToken }, sent as X-Step-Up on the protected call.
import { NextResponse } from 'next/server'
import { requireUser } from '@/lib/auth-server'
import { STEP_UP_PURPOSES, verifyPasskeyStepUp, verifyStepUpCode, type StepUpPurpose } from '@/lib/step-up'
import { CodeError } from '@/lib/email-codes'
import { parseBody, z } from '@/lib/validate'

export const dynamic = 'force-dynamic'

const schema = z.object({
  purpose: z.enum(STEP_UP_PURPOSES as [StepUpPurpose, ...StepUpPurpose[]]),
  code: z.string().trim().regex(/^\d{6}$/).optional(),
  challengeToken: z.string().optional(),
  response: z.any().optional(),
})

export async function POST(request: Request) {
  const auth = await requireUser(request)
  if (!auth.ok) return auth.response
  const parsed = await parseBody(request, schema)
  if (!parsed.ok) return parsed.response
  const { purpose, code, challengeToken, response } = parsed.data
  if (code) {
    try {
      return NextResponse.json({ stepUpToken: await verifyStepUpCode(auth.user, purpose, code) })
    } catch (e) {
      if (e instanceof CodeError) return NextResponse.json({ error: e.message, code: e.code }, { status: 400 })
      throw e
    }
  }
  if (!challengeToken || !response) return NextResponse.json({ error: 'Confirm with Face ID or a code', code: 'INVALID_BODY' }, { status: 400 })
  const token = await verifyPasskeyStepUp(auth.user.id, challengeToken, response)
  return token ? NextResponse.json({ stepUpToken: token }) : NextResponse.json({ error: 'That didn’t work — try again', code: 'STEP_UP_FAILED' }, { status: 400 })
}
