// GET → the launch switches the app needs (lib/flags.ts).
import { NextResponse } from 'next/server'
import { flags } from '@/lib/flags'

export const dynamic = 'force-dynamic'

export async function GET() {
  return NextResponse.json(flags(), { headers: { 'Cache-Control': 'no-store' } })
}
