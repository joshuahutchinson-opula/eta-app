// Spec 3 · Booking — acceptance tests, named exactly as the checklist.
import { describe, it } from 'vitest'

describe("Spec 3 · Booking", () => {
  it.todo("Only times with free places are offered; full times are greyed out.")
  it.todo("10 people booking the last place at once: exactly one booking, nothing charged to the others.")
  it.todo("Pay-now and deposit bookings take exactly the right amount from the wallet; pay-at-the-place takes nothing.")
  it.todo("A failed top-up makes no booking and holds no place.")
  it.todo("Overlapping bookings for the same customer are warned about.")
  it.todo("Every booking appears in the right trip day and on Your Day with its code and QR.")
})
