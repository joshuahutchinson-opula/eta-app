// Spec 4 · The plan and splitting — acceptance tests, named exactly as the checklist.
import { describe, it } from 'vitest'

describe("Spec 4 · The plan and splitting", () => {
  it.todo("Every booking, ticket and ride lands on the right day for every person on it.")
  it.todo("Split shares add up exactly to the price; each share comes from its payer's wallet and earns that payer's points.")
  it.todo("Unpaid shares at the deadline give the booker Cover the rest or Cancel; Cancel refunds every paid share in full.")
  it.todo("No money ever moves from one guest's wallet to another's.")
  it.todo("Pay for what I had: each person is charged exactly their items, plus their even share of shared items and their proportional share of tax and service charge. Every item is paid for once, and the parts add up exactly to the bill.")
  it.todo("Enter my amount can't go over what's left, and the bill closes only at exactly zero.")
  it.todo("Parts unpaid after 20 minutes are charged to the person who started the split, once.")
})
