// Spec 5 · Getting in — acceptance tests, named exactly as the checklist.
import { describe, it } from 'vitest'

describe("Spec 5 · Getting in", () => {
  it.todo("Live QR: the code changes every 30 seconds, and a code older than 60 seconds is refused. Fixed QR: the code stops working when the event ends, or as soon as the ticket is sent on.")
  it.todo("A ticket checks in once; a second scan, on any door phone, shows Already used.")
  it.todo("Door mode works offline with the downloaded list and syncs without letting a ticket in twice.")
  it.todo("Sending a ticket on stops the old QR at once.")
  it.todo("Door staff logins can't see money or change the event.")
})
