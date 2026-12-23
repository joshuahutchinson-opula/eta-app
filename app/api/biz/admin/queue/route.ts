// GET — the admin work queue (Spec 7): everything that needs a person, oldest
// first, with each queue's target time. Also second-admin approvals waiting.
import { NextResponse } from 'next/server'
import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { requireAdminUser } from '@/lib/admin-route'
import { approvalMissing } from '@/lib/biz'
import { settings } from '@/lib/settings'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const auth = await requireAdminUser(request)
  if (!auth.ok) return auth.response
  const targets = (await settings('business')).queueTargets
  const [applications, changes, fraudUsers, fraudBusinesses, fraudAlerts, reports, cases, pending] = await Promise.all([
    prisma.vendor.findMany({ where: { state: 'APPLIED' }, orderBy: { appliedAt: 'asc' }, select: { id: true, name: true, category: true, city: true, appliedAt: true, broughtBy: true, licenceUrl: true, licenceCheckedAt: true } }),
    prisma.vendor.findMany({ where: { NOT: { pendingChanges: { equals: Prisma.AnyNull } } }, orderBy: { updatedAt: 'asc' }, select: { id: true, name: true, pendingChanges: true, updatedAt: true } }),
    prisma.user.findMany({ where: { pausedAt: { not: null }, closedAt: null }, orderBy: { pausedAt: 'asc' }, select: { id: true, name: true, email: true, pausedAt: true, pausedReason: true } }),
    prisma.vendor.findMany({ where: { state: 'PAUSED' }, orderBy: { stateChangedAt: 'asc' }, select: { id: true, name: true, stateReason: true, stateChangedAt: true, fraudReview: true } }),
    prisma.fraudAlert.findMany({ where: { resolvedAt: null }, orderBy: { createdAt: 'asc' }, take: 100, select: { id: true, kind: true, userId: true, createdAt: true } }),
    prisma.report.findMany({ where: { status: 'PENDING' }, orderBy: { createdAt: 'asc' }, take: 100 }),
    prisma.supportCase.findMany({ where: { closedAt: null }, orderBy: { createdAt: 'asc' }, take: 100 }),
    prisma.adminAction.findMany({ where: { status: 'PENDING' }, orderBy: { createdAt: 'asc' } }),
  ])
  // Spec 5: events waiting to be checked, and early payout requests.
  const [events, earlyPayouts] = await Promise.all([
    prisma.event.findMany({ where: { status: 'IN_REVIEW' }, orderBy: { submittedAt: 'asc' }, select: { id: true, title: true, promoterName: true, startAt: true, submittedAt: true, vendorId: true } }),
    prisma.earlyPayout.findMany({ where: { status: 'REQUESTED' }, orderBy: { createdAt: 'asc' }, include: { event: { select: { title: true, startAt: true } } } }),
  ])
  const apps = await Promise.all(applications.map(async a => ({ ...a, missing: await approvalMissing(a.id) })))
  return NextResponse.json({
    targets,
    secondAdmin: pending.map(p => ({ ...p, mine: p.adminId === auth.user.id })),
    applications: apps,
    content: changes,
    events,
    earlyPayouts,
    fraud: { accounts: fraudUsers, businesses: fraudBusinesses, alerts: fraudAlerts },
    reports,
    support: cases,
  })
}
