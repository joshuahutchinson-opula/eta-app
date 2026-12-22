// Spec 4 · States, ending and cancelling — acceptance tests, named exactly as the checklist.
import { describe, it } from 'vitest'

describe("Spec 4 · States, ending and cancelling", () => {
  it.todo("Upcoming becomes Active only after a tap; Active becomes Ended at 11:59 pm Jamaica time on the last day or on End trip early.")
  it.todo("Ending refunds each person's wallet leftover once, unless they chose Keep my balance.")
  it.todo("Shortening a trip shows each affected booking's refund before confirming, and applies it exactly.")
  it.todo("Cancelling cancels every booking under its own rule and refunds every wallet, once each, even if tapped twice.")
  it.todo("Home shows the right stage for each trip state.")
})
