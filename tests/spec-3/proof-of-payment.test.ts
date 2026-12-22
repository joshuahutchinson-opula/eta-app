// Spec 3 · Proof of payment — acceptance tests, named exactly as the checklist.
import { describe, it } from 'vitest'

describe("Spec 3 · Proof of payment", () => {
  it.todo("Scanning a booking QR shows the vendor the true status from ETA (paid in full, deposit plus balance, or pay at the place) within 2 seconds.")
  it.todo("A QR for a cancelled booking, another vendor or another day shows \"Not valid\" with the reason.")
  it.todo("The booking code and tapping the name in Today give the same result as scanning.")
  it.todo("Scan & Pay for a booking already paid in full is stopped before any money moves.")
  it.todo("Paying a balance updates both phones to Paid in full.")
  it.todo("With no signal, the vendor app shows the right status for today's bookings.")
})
