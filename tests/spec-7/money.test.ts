// Spec 7 · Money — acceptance tests, named exactly as the checklist.
import { describe, it } from 'vitest'

describe("Spec 7 · Money", () => {
  it.todo("Coming to you, Next payout and Paid out always add up to every payment, minus fees and refunds.")
  it.todo("Refunds come from waiting money first, then the next payout, and return ETA's fee on a full refund.")
  it.todo("Changing bank details holds the next payout 3 days and notifies the owner.")
  it.todo("Monthly statements match the Money screen to the cent.")
})
