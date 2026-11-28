// lib/here-now.ts — "<n> here now": how many different people QR-checked in
// at a vendor in the last two hours. Real scans only (CheckIn.method "qr"),
// never the old typed Vendor.whoThere number. Under three it's hidden
// (reported as 0), so a single visit doesn't read as a crowd. The same
// count drives the vendor cards, the vendor page, "Trending" ranking and the
// saved-vendor push alert.
import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'

export const HERE_NOW_WINDOW_MS = 2 * 3600000
export const HERE_NOW_MIN = 3

/** Shown count: the real number from three up, otherwise 0 (hidden). */
export const shownHereNow = (n: number) => (n >= HERE_NOW_MIN ? n : 0)

/** vendorId → people here now (already hidden under 3). Vendors with nobody are left out. */
export async function hereNowCounts(vendorIds?: string[]): Promise<Map<string, number>> {
  if (vendorIds && vendorIds.length === 0) return new Map()
  const since = new Date(Date.now() - HERE_NOW_WINDOW_MS)
  const rows = await prisma.$queryRaw<Array<{ vendorId: string; n: bigint }>>`
    SELECT "vendorId", COUNT(DISTINCT "userId") AS n
    FROM "CheckIn"
    WHERE "method" = 'qr' AND "createdAt" >= ${since} AND "vendorId" IS NOT NULL
    ${vendorIds ? Prisma.sql`AND "vendorId" IN (${Prisma.join(vendorIds)})` : Prisma.empty}
    GROUP BY "vendorId"`
  const out = new Map<string, number>()
  for (const r of rows) {
    const n = shownHereNow(Number(r.n))
    if (n) out.set(r.vendorId, n)
  }
  return out
}

export async function hereNowFor(vendorId: string): Promise<number> {
  return (await hereNowCounts([vendorId])).get(vendorId) ?? 0
}

/** Replaces each row's whoThere with the real count (rows must have id). */
export async function withHereNow<T extends { id: string }>(rows: T[]): Promise<Array<Omit<T, 'whoThere'> & { whoThere: number }>> {
  const counts = await hereNowCounts(rows.map(r => r.id))
  return rows.map(r => ({ ...r, whoThere: counts.get(r.id) ?? 0 }))
}
