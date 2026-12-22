// Spec 5 · Refunds and payouts — acceptance tests, named exactly as the checklist.
import { describe, it } from 'vitest'

describe("Spec 5 · Refunds and payouts", () => {
  it.todo("Each refund rule refunds exactly at the right times, to the wallet, with points taken back.")
  it.todo("Cancelling an event refunds every ticket in full, once, even if the promoter taps twice.")
  it.todo("A big change offers every guest a refund for 7 days; a small change doesn't.")
  it.todo("Sell back refunds the original guest only when the ticket is bought again.")
  it.todo("The promoter is paid only after the event, 7 days later, minus 5%, and never for refunded tickets.")
})
