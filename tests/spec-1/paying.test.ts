// Spec 1 · Paying — acceptance tests, named exactly as the checklist.
import { describe, it } from 'vitest'

describe("Spec 1 · Paying", () => {
  it.todo("A live vendor code pays that vendor; an expired, altered or other vendor's code is refused.")
  it.todo("A covered payment completes in one step; double-tapping creates one payment and one set of points.")
  it.todo("The vendor's screen and notification show the payment within 5 seconds.")
  it.todo("Ledger: purchase = ETA fee + vendor share, to the cent, for 100 random amounts in USD and JMD.")
})
