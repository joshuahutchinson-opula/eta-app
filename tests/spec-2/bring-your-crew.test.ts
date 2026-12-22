// Spec 2 · bring-your-crew — acceptance tests, named exactly as the checklist.
import { describe, it } from 'vitest'

describe("Spec 2 · bring-your-crew", () => {
  it.todo("A link applies its code at sign-up, including after onboarding and an app restart; a typed code works the same.")
  it.todo("A code added in Profile works within 7 days and before spending, and is refused otherwise.")
  it.todo("The first code applied can't be changed.")
  it.todo("The friend's first $10 from the wallet (several payments, tips excluded) qualifies; $9.99 doesn't.")
  it.todo("Qualifying pays 200 to the friend and 300 to the inviter, both pending 3 days, exactly once, even with simultaneous payments.")
  it.todo("A refund under $10 during the 3 days cancels both bonuses; after that they stand.")
  it.todo("Day 91 with no qualifying spend → Expired; no bonuses.")
  it.todo("Same device, card or phone → Rejected; more than 5 in a week → Held for review.")
  it.todo("The 26th referral in a year pays the friend but not the inviter.")
  it.todo("Each notification in the table is sent once, at the right moment.")
  it.todo("The inviter's list and the friend's progress card always match the referral's state and spend.")
  it.todo("Every bonus is a points ledger line linked to its referral; balances equal the ledger.")
})
