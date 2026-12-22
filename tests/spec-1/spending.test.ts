// Spec 1 · Spending — acceptance tests, named exactly as the checklist.
import { describe, it } from 'vitest'

describe("Spec 1 · Spending", () => {
  it.todo("Redeem checks points, tier, per-person limit, daily cap, monthly budget and pause, and 10 simultaneous taps give at most what the limits allow.")
  it.todo("A voucher works once, only at its vendor, only before it expires.")
  it.todo("Cancelling or expiry gives the points back exactly once.")
  it.todo("Give Back takes exactly the amount chosen (10 or more, never more than available).")
})
