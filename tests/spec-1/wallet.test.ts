// Spec 1 · Wallet — acceptance tests, named exactly as the checklist.
import { describe, it } from 'vitest'

describe("Spec 1 · Wallet", () => {
  it.todo("A top-up reaches the wallet only after WiPay's confirmation; a declined card adds nothing; a repeated confirmation adds it once.")
  it.todo("\"Top up $X and pay\" tops up exactly the shortfall and completes the payment once the top-up is confirmed.")
  it.todo("Wallet limits ($2,000 balance, $2,000 a day) hold.")
  it.todo("At 11:59 pm on the trip's last day the leftover is refunded to the card automatically, within 5 minutes, and the app shows \"Refund sent\".")
  it.todo("Cancelling a trip starts the leftover refund within 5 minutes.")
  it.todo("\"Keep my balance\" stops the automatic refund; \"Refund my balance\" sends it straight away, for locals too.")
  it.todo("With several top-ups, the refund goes to each card newest first and never exceeds any top-up.")
  it.todo("Money tied to an open booking or dispute is held back and refunded when it closes.")
  it.todo("Promo credit is spent first and never refunded to a card.")
  it.todo("Every top-up goes through 3D Secure; one that fails or skips it adds nothing to the wallet.")
})
