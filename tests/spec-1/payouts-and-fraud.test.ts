// Spec 1 · Payouts and fraud — acceptance tests, named exactly as the checklist.
import { describe, it } from 'vitest'

describe("Spec 1 · Payouts and fraud", () => {
  it.todo("Sales stay held 7 days, then become available; the Monday batch includes every vendor with J$2,000 or more available.")
  it.todo("Marking a payout paid moves the balance to zero and produces the statement.")
  it.todo("Each fraud signal in the table pauses redeeming, and clearing it lifts the pause.")
  it.todo("Daily reconciliation: ETA's records match WiPay's report to the cent, or an admin is alerted.")
})
