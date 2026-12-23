// lib/privacy.ts — what other people see of someone (Spec 6): first name,
// last initial, photo and tier. Never email, phone or spending.
// maskPeople() walks an API response and shortens every name found under a
// person key ("user", "author", "member", "holder", "guest"), and drops
// contact fields there.

const PERSON_KEYS = new Set(['user', 'author', 'member', 'holder', 'guest', 'referee', 'referrer', 'owner'])
const PRIVATE = ['email', 'phone', 'whatsappNumber', 'walletBalance', 'emergencyContactName', 'emergencyContactPhone', 'dateOfBirth', 'password']

export function shortName(name: string | null | undefined): string {
  const [first, ...rest] = (name ?? '').trim().split(/\s+/)
  const last = rest.length ? rest[rest.length - 1] : ''
  return last ? `${first} ${last[0].toUpperCase()}.` : first || 'ETA member'
}

function scrubPerson(p: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(p)) {
    if (PRIVATE.includes(k)) continue
    out[k] = k === 'name' && typeof v === 'string' ? shortName(v) : maskPeople(v)
  }
  return out
}

export function maskPeople<T>(value: T): T {
  if (Array.isArray(value)) return value.map(v => maskPeople(v)) as T
  if (!value || typeof value !== 'object' || value instanceof Date) return value
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    out[k] = PERSON_KEYS.has(k) && v && typeof v === 'object' && !Array.isArray(v) ? scrubPerson(v as Record<string, unknown>) : maskPeople(v)
  }
  return out as T
}
