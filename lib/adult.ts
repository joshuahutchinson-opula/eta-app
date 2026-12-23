// lib/adult.ts — 18+ places and events (Spec 6). They're listed only to
// people who passed the one-time age check or ID verification, and never to
// anyone under 18. Guest-facing routes wrap their work in withViewer(): list
// queries for vendors and events inside it skip adultOnly rows unless the
// viewer is an adult (lib/prisma.ts applies the filter). Detail routes call
// adultGate() for the one row they show.
import { AsyncLocalStorage } from 'node:async_hooks'
import { NextResponse } from 'next/server'
import { userIdFromRequest } from '@/lib/auth-server'
import { adultAccess, type AdultAccess } from '@/lib/id-verify'

export const viewerStore = new AsyncLocalStorage<{ access: AdultAccess }>()
// lib/prisma.ts reads it from here (it can't import this file without a cycle).
;(globalThis as { __etaViewerStore?: unknown }).__etaViewerStore = viewerStore

export async function accessFor(request: Request): Promise<AdultAccess> {
  const id = userIdFromRequest(request)
  if (!id) return 'unknown'
  const { prisma } = await import('@/lib/prisma')
  const u = await prisma.user.findUnique({ where: { id }, select: { dateOfBirth: true, ageConfirmedAt: true, idVerifiedAt: true } })
  return adultAccess(u)
}

/** Runs fn with 18+ rows hidden from list queries unless the caller is an adult. */
export async function withViewer<T>(request: Request, fn: () => Promise<T>): Promise<T> {
  const access = await accessFor(request)
  return viewerStore.run({ access }, fn)
}

/** For a detail page: null if it can be shown, else the response to return. */
export async function adultGate(request: Request, adultOnly: boolean | null | undefined): Promise<NextResponse | null> {
  if (!adultOnly) return null
  const access = await accessFor(request)
  if (access === 'adult') return null
  if (access === 'minor') return NextResponse.json({ error: 'Not found' }, { status: 404 })
  return NextResponse.json({ error: 'This place is for adults. Confirm you’re 18 or over to see it.', code: 'AGE_CHECK_REQUIRED' }, { status: 403 })
}

/**
 * For a business's detail page: a business that isn't LIVE (Spec 7) is shown
 * only to its own team. Everyone else gets 404, as if it weren't there.
 */
export async function liveGate(request: Request, vendor: { id: string; state: string } | null | undefined): Promise<NextResponse | null> {
  if (!vendor || vendor.state === 'LIVE') return null
  const id = userIdFromRequest(request)
  if (id) {
    const { prisma } = await import('@/lib/prisma')
    if (await prisma.businessMember.count({ where: { vendorId: vendor.id, userId: id, removedAt: null } })) return null
  }
  return NextResponse.json({ error: 'Not found' }, { status: 404 })
}
