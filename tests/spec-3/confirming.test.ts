// Spec 3 · Confirming — acceptance tests, named exactly as the checklist.
import { describe, it } from 'vitest'

describe("Spec 3 · Confirming", () => {
  it.todo("Instant vendors confirm and charge immediately; on-request bookings charge nothing until the vendor accepts.")
  it.todo("Accept, Decline and Suggest another time each move the booking to the right state and notify the customer.")
  it.todo("No reply in 2 hours (or 1 hour before start) declines with nothing charged.")
})
