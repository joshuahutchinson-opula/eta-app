// Spec 5 · Selling — acceptance tests, named exactly as the checklist.
import { describe, it } from 'vitest'

describe("Spec 5 · Selling", () => {
  it.todo("500 buyers for the last 20 tickets: exactly 20 held, nothing charged to the rest.")
  it.todo("A hold that runs out puts the tickets back on sale and charges nothing.")
  it.todo("Early bird stops at its date or count; Insider early access lets only Insider and Yaadie buy before its time.")
  it.todo("An account can hold only one ticket per event, across all ticket types and orders.")
  it.todo("The amount taken from the wallet equals the ticket prices minus any promo code, with nothing added.")
  it.todo("A table reservation adds its crew to the table, and each ticket holder on it sees the table on their ticket.")
  it.todo("Early payouts never exceed 50% of a promoter's sales for that event.")
})
