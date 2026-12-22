// Spec 4 · The trip — acceptance tests, named exactly as the checklist.
import { describe, it } from 'vitest'

describe("Spec 4 · The trip", () => {
  it.todo("A trip can't be saved without at least one town and valid dates; trips longer than 30 days or more than 6 months ahead are refused.")
  it.todo("A person can't be on two trips with overlapping days; joining offers Join and merge, which moves their bookings into the trip.")
  it.todo("A guest's trip on the phone moves to their account at sign-up.")
  it.todo("Existing travel trips, group trips and crew groups are moved into the new trip once, with nothing lost.")
})
