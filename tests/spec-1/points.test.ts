// Spec 1 · Points — acceptance tests, named exactly as the checklist.
import { describe, it } from 'vitest'

describe("Spec 1 · Points", () => {
  it.todo("$30.75 + $5 tip earns 61 pending points; nothing for the tip, cash or promo credit.")
  it.todo("Pending points become available after 3 days and can't be spent before.")
  it.todo("Quiet hours, rainy day and birthday each give 2×; two at once still give 2×.")
  it.todo("Per-payment (2,000) and daily (5,000) limits hold and flag the account.")
  it.todo("Points balance always equals the sum of the ledger, for every account, after every test.")
})
