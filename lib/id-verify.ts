// lib/id-verify.ts — optional ID check (Spec 6): a photo of a passport or ID
// and a selfie, checked by an ID provider in about a minute. ETA keeps only
// the result (verified, date of birth, the photo for the Verified 18+
// badge); the ID images stay with the provider.
//
// The provider sits behind IdProvider. ID_PROVIDER picks it; until a real
// one is chosen (see docs/build-notes.md) the fake is used, which approves
// with the date of birth passed to it. Tests always use the fake.
import { prisma } from '@/lib/prisma'
import { settings } from '@/lib/settings'

export interface IdResult {
  ref: string
  status: 'verified' | 'rejected' | 'pending'
  dateOfBirth?: string // YYYY-MM-DD
  /** The selfie or face crop for the badge (the provider's hosted URL or our upload). */
  photoUrl?: string
}

export interface IdProvider {
  /** Starts a check; returns where to send the person and the provider's reference. */
  start(userId: string): Promise<{ ref: string; url: string }>
  /** The outcome for a reference (from the provider's webhook or a poll). */
  result(ref: string): Promise<IdResult>
}

/** Fake provider: the result is whatever the test (or dev) set for the ref. */
export const fakeIdProvider: IdProvider & { outcomes: Map<string, IdResult> } = {
  outcomes: new Map(),
  async start(userId) {
    const ref = `fake_${userId}_${Date.now()}`
    return { ref, url: `/account/id-check?ref=${ref}` }
  },
  async result(ref) {
    return this.outcomes.get(ref) ?? { ref, status: 'pending' }
  },
}

export function idProvider(): IdProvider {
  // A real provider is wired in here once chosen; see docs/build-notes.md.
  return fakeIdProvider
}

export async function startIdCheck(userId: string) {
  const s = await idProvider().start(userId)
  await prisma.user.update({ where: { id: userId }, data: { idCheckRef: s.ref } })
  return s
}

/** Stores only the result. Returns the user's new state. */
export async function completeIdCheck(userId: string, ref: string): Promise<IdResult> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { idCheckRef: true } })
  if (!user || user.idCheckRef !== ref) return { ref, status: 'rejected' }
  const r = await idProvider().result(ref)
  if (r.status === 'verified') {
    await prisma.user.update({
      where: { id: userId },
      data: { idVerifiedAt: new Date(), dateOfBirth: r.dateOfBirth ?? undefined, ageConfirmedAt: new Date(), idPhotoUrl: r.photoUrl ?? null, idCheckRef: null },
    })
  }
  return r
}

/** Age in whole years on a date, from YYYY-MM-DD. */
export function ageOn(dob: string, on = new Date()): number {
  const [y, m, d] = dob.split('-').map(Number)
  let age = on.getUTCFullYear() - y
  if (on.getUTCMonth() + 1 < m || (on.getUTCMonth() + 1 === m && on.getUTCDate() < d)) age--
  return age
}

export type AdultAccess = 'adult' | 'unknown' | 'minor'

/** Whether 18+ places and events can be shown to this person. */
export function adultAccess(u: { dateOfBirth?: string | null; ageConfirmedAt?: Date | null; idVerifiedAt?: Date | null } | null): AdultAccess {
  if (!u?.dateOfBirth || !(u.ageConfirmedAt || u.idVerifiedAt)) return 'unknown'
  return ageOn(u.dateOfBirth) >= 18 ? 'adult' : 'minor'
}

/** Should the "Verify once, skip ID checks at the door" prompt show? */
export async function shouldPromptId(userId: string): Promise<boolean> {
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { idVerifiedAt: true, idPromptSnoozedUntil: true } })
  return Boolean(u && !u.idVerifiedAt && !(u.idPromptSnoozedUntil && u.idPromptSnoozedUntil > new Date()))
}

/** Not now: hidden for accounts.idPromptSnoozeDays. */
export async function snoozeIdPrompt(userId: string): Promise<Date> {
  const days = (await settings('accounts')).idPromptSnoozeDays
  const until = new Date(Date.now() + days * 86_400_000)
  await prisma.user.update({ where: { id: userId }, data: { idPromptSnoozedUntil: until } })
  return until
}
