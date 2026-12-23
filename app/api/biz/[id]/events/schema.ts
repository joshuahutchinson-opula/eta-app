// Request shapes for the promoter's event routes (Spec 5).
import { City } from '@prisma/client'
import { z } from '@/lib/validate'

const when = z.coerce.date()
const media = z.array(z.string().url().max(500)).max(20)

export const typeSchema = z.object({
  name: z.string().trim().min(1).max(60),
  kind: z.enum(['FREE', 'PAID', 'EARLY_BIRD', 'VIP', 'TABLE']),
  description: z.string().trim().max(500).nullish(),
  priceCents: z.number().int().min(0).max(10_000_000),
  quantity: z.number().int().min(1).max(100_000),
  salesStart: when.nullish(),
  salesEnd: when.nullish(),
  tableSize: z.number().int().min(2).max(50).nullish(),
  rank: z.number().int().min(0).max(10).optional(),
})

export const eventSchema = z.object({
  title: z.string().trim().min(2).max(120),
  description: z.string().trim().min(1).max(5000),
  venueName: z.string().trim().min(1).max(120),
  lat: z.number().min(-90).max(90).nullish(),
  lng: z.number().min(-180).max(180).nullish(),
  city: z.nativeEnum(City),
  startAt: when,
  endAt: when,
  imageUrl: z.string().url().max(500).nullish(),
  videos: media.optional(),
  photos: media.optional(),
  adultOnly: z.boolean().optional(),
  refundRule: z.enum(['NONE', 'DAYS_7', 'HOURS_24']).optional(),
  sellBack: z.boolean().optional(),
  reentry: z.boolean().optional(),
  qrMode: z.enum(['FIXED', 'LIVE']).optional(),
  noTicket: z.boolean().optional(),
  earlyAccessUntil: when.nullish(),
  types: z.array(typeSchema).max(20).optional(),
})

export const patchSchema = eventSchema.omit({ types: true, city: true, noTicket: true, adultOnly: true }).partial().extend({
  headlinerOut: z.boolean().optional(),
  lineupAdded: z.string().trim().max(200).optional(),
})
