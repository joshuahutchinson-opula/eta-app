// Request shapes for smart packages.
import { z, dateOnly, hhmm } from '@/lib/validate'
import { CITY_CODES } from '@/lib/regions'

export const stopsSchema = z.array(z.object({ type: z.enum(['vendor', 'photospot']), id: z.string().min(1).max(40), time: hhmm })).min(1).max(8)

export const quoteSchema = z.object({ day: dateOnly, partySize: z.number().int().min(1).max(20), stops: stopsSchema })

export const bookSchema = quoteSchema.extend({
  title: z.string().trim().min(1).max(80),
  city: z.enum(CITY_CODES as [string, ...string[]]),
  crewUserIds: z.array(z.string().min(1)).max(19).optional(),
  requestKey: z.string().min(8).max(80).optional(),
})
