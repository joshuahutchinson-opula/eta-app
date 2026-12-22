// Spec 6 · Security — acceptance tests, named exactly as the checklist.
import { describe, it } from 'vitest'

describe("Spec 6 · Security", () => {
  it.todo("Signing out a phone, or Sign out everywhere, stops its sessions at once.")
  it.todo("Face ID or the passcode is asked before each action listed under Protecting money.")
  it.todo("A new phone sign-in sends a notice; This wasn't me signs out everywhere and pauses the wallet.")
})
