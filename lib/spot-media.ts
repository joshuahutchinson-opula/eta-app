// lib/spot-media.ts — the photo spots' Cloudinary media (prisma/photo-spot-media.ts)
// for screens that need a spot's video or photo by name (the first questions,
// the website's Get ETA). Pure data: safe in the browser.
import { PHOTO_SPOT_MEDIA } from '@/prisma/photo-spot-media'

export type SpotKey = 'ricks' | 'westEnd' | 'sevenMile' | 'lighthouse' | 'boobyCay' | 'blueHole' | 'mayfield'
const NAMES: Record<SpotKey, string> = {
  ricks: "Rick's Café sunset",
  westEnd: 'West End cliffs',
  sevenMile: 'Seven Mile Beach panorama',
  lighthouse: 'Negril Lighthouse grounds',
  boobyCay: 'Booby Cay Island',
  blueHole: 'Blue Hole Mineral Spring',
  mayfield: 'Mayfield Falls'
}

/** A spot's first video (if any) and its cover photo as the poster. */
export function spotMedia(key: SpotKey): { video: string | null; photo: string } {
  const m = PHOTO_SPOT_MEDIA[NAMES[key]]
  return { video: m?.videos[0] ?? null, photo: m?.officialPhoto ?? '' }
}
