// Spec 7 · Getting paid — acceptance tests, named exactly as the checklist.
import { describe, it } from 'vitest'

describe("Spec 7 · Getting paid", () => {
  it.todo("The vendor's screen shows a payment within 3 seconds of the guest paying, with the right amount, name and time.")
  it.todo("Make a bill: the guest sees the bill and can't change the amount.")
  it.todo("A QR shows the real business name on the guest's screen before they pay.")
})
