// lib/rewards.ts — the reward catalog lives in the Reward table (tied to
// participating vendors and a region), managed through the vendor-app/admin
// APIs; the server reads the table.
import type { City } from '@prisma/client'

export interface RewardItem {
  id: string
  name: string
  cost: number
  description: string
  icon: string
  minTier?: string | null
  /** Days the voucher stays valid after redeeming. */
  validDays: number
  /** Null = everywhere in Jamaica. */
  city?: string | null
  vendors?: Array<{ id: string; name: string; image?: string | null; premium?: boolean }>
  /** Needs a QR visit to one of the vendors first (signed-in callers only). */
  locked?: boolean
  requiresVisit?: boolean
  /** Rewards hub filter: vendor | insider | events | eta. */
  category?: RewardCategory
  /** "local" = local-flavoured perk, only listed for locals. */
  audience?: string
  rotatingQr?: boolean
  event?: { id: string; title: string; startAt: string } | null
  /** Left under the reward's caps. */
  left?: { today: number; month: number }
}

export type RewardCategory = 'vendor' | 'insider' | 'events' | 'eta'
export const REWARD_FILTERS = ['all', 'vendor', 'insider', 'events', 'eta'] as const
