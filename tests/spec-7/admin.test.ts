// Spec 7 · Admin — acceptance tests, named exactly as the checklist.
import { describe, it } from 'vitest'

describe("Spec 7 · Admin", () => {
  it.todo("Every admin action needs a reason and is logged with who did it.")
  it.todo("Removing a business and refunds over US$500 need a second admin.")
  it.todo("Admin accounts can't change money records directly or pay themselves.")
})
