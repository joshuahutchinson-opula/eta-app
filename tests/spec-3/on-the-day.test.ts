// Spec 3 · On the day — acceptance tests, named exactly as the checklist.
import { describe, it } from 'vitest'

describe("Spec 3 · On the day", () => {
  it.todo("Scan & Pay at that vendor that day, or scanning the booking QR, completes the booking once.")
  it.todo("Arrived and No-show work until midnight; untouched bookings close as Completed (paid) or Unconfirmed (free) at midnight.")
  it.todo("2 no-shows in 90 days require a deposit for free bookings.")
})
