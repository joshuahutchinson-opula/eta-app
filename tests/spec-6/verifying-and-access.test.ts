// Spec 6 · Verifying and access — acceptance tests, named exactly as the checklist.
import { describe, it } from 'vitest'

describe("Spec 6 · Verifying and access", () => {
  it.todo("Every action in the Verifying table is refused by the server until its step is done, not just hidden in the app.")
  it.todo("A phone number can be on only one account.")
  it.todo("Business and admin actions are refused for personal accounts without that link or role.")
  it.todo("A paused account can't top up, pay or redeem, but its tickets still scan.")
  it.todo("Age-restricted places and 18+ events show only after the age check or ID verification, and never to anyone under 18.")
  it.todo("Tickets for ID-verified people show Verified 18+ with their photo; others don't.")
  it.todo("Not now hides the ID prompt for 30 days.")
  it.todo("ETA stores the verification result, not the ID images.")
})
