import { text, z } from '@/lib/validate'

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)
const day = z.array(time).max(96)
export const bookableSchema = z.object({
  kind: z.enum(['TABLE', 'EXPERIENCE', 'RIDE']),
  name: text(120).min(1),
  times: z.object({ sun: day, mon: day, tue: day, wed: day, thu: day, fri: day, sat: day }).partial(),
  placesPerTime: z.number().int().min(1).max(1000),
  countBy: z.enum(['PEOPLE', 'TABLES']).optional(),
  tableSize: z.number().int().min(1).max(50).nullable().optional(),
  partyMin: z.number().int().min(1).max(100).optional(),
  partyMax: z.number().int().min(1).max(100).optional(),
  minAheadHours: z.number().int().min(0).max(24 * 30).nullable().optional(),
  maxAheadDays: z.number().int().min(1).max(730).optional(),
  durationMinutes: z.number().int().min(15).max(24 * 60).optional(),
  confirmMode: z.enum(['INSTANT', 'REQUEST']),
  payment: z.enum(['FREE', 'PAY_NOW', 'DEPOSIT', 'AT_PLACE']),
  depositBps: z.number().int().min(0).max(10000).optional(),
  priceCents: z.number().int().min(0).max(10_000_000).optional(),
  perPerson: z.boolean().optional(),
  rule: z.enum(['FLEXIBLE', 'STANDARD', 'STRICT']).optional(),
  closedDays: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).max(366).optional(),
  active: z.boolean().optional(),
})
