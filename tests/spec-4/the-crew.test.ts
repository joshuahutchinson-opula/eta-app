// Spec 4 · The crew — acceptance tests, named exactly as the checklist.
import { describe, it } from 'vitest'

describe("Spec 4 · The crew", () => {
  it.todo("A trip link joins the trip only with an account; a turned-off link refuses with the right message.")
  it.todo("A new account made from a trip link is recorded as a Bring Your Crew invite (Spec 2).")
  it.todo("Each permission in the Who can do what table is enforced by the server, not just hidden in the app.")
  it.todo("Leaving keeps the person's own bookings and moves them to a trip of their own.")
  it.todo("Location sharing is off by default, seen only by the crew, and stops when the trip ends or the person leaves.")
})
