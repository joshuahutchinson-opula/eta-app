import { text, z } from '@/lib/validate'
import { DIETARY_TAGS } from '@/lib/dietary'

/** A menu item as the business edits it. Price is US dollars (null = not listed), as guests' pages read it. */
export const menuItemSchema = z.object({
  name: text(80).min(1),
  description: text(300).nullable().optional(),
  price: z.number().finite().min(0).max(100000).nullable().optional(),
  imageUrl: z.string().trim().url().max(500).nullable().optional(),
  dietaryTags: z.array(z.enum(DIETARY_TAGS)).max(DIETARY_TAGS.length).optional(),
  section: text(40).nullable().optional(),
  available: z.boolean().optional(),
})

export const MENU_SELECT = { id: true, name: true, description: true, price: true, imageUrl: true, dietaryTags: true, section: true, sortOrder: true, available: true } as const
