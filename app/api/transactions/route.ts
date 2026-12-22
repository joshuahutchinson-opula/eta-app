import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireUser } from '@/lib/auth-server'

export const dynamic = 'force-dynamic'

// GET — the signed-in caller's transactions only. Never anyone else's.
export async function GET(request: Request) {
  const auth = await requireUser(request, { message: 'Log in to see your wallet' })
  if (!auth.ok) return auth.response
  try {
    const transactions = await prisma.transaction.findMany({
      where: { userId: auth.user.id },
      orderBy: { createdAt: 'desc' },
      include: { vendor: { select: { name: true } } }
    })
    return NextResponse.json(transactions)
  } catch (error) {
    console.error('Error fetching transactions:', error)
    return NextResponse.json({ error: 'Something went wrong — try again' }, { status: 500 })
  }
}

// No POST: money records are never written by hand, not even by admins
// (Spec 7). Refunds and point adjustments go through the admin tools
// (/api/biz/admin/actions), which log a reason for each.
