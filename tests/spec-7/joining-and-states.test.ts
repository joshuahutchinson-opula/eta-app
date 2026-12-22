// Spec 7 · Joining and states — acceptance tests, named exactly as the checklist.
import { describe, it } from 'vitest'

describe("Spec 7 · Joining and states", () => {
  it.todo("A business can't be seen, paid or booked until it's Live.")
  it.todo("Approval needs the owner's verified ID, bank details and the accepted agreement.")
  it.todo("Paused hides the business and stops new bookings, while existing bookings and earned payouts continue (unless under fraud review).")
  it.todo("Removing a business refunds future bookings and tickets in full.")
})
