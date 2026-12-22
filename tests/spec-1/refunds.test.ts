// Spec 1 · Refunds — acceptance tests, named exactly as the checklist.
import { describe, it } from 'vitest'

describe("Spec 1 · Refunds", () => {
  it.todo("Full and partial refunds return the right money to the right place and take back the right points.")
  it.todo("A refund after points are spent leaves a negative balance and blocks redeeming until positive.")
  it.todo("A refund that takes lifetime points below a threshold lowers the tier and tells the customer.")
  it.todo("The vendor's balance drops by the refunded share; a paid-out vendor's next payout is smaller.")
})
