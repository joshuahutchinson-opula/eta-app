// lib/flags-client.ts — the launch switches (lib/flags.ts) on the client.
// Both start OFF until /api/config answers, so nothing ever looks live that
// isn't. The last answer is remembered so the next launch starts right.
'use client'

import { useEffect, useState } from 'react'
import type { Flags } from '@/lib/flags'

const KEY = 'eta_flags'
const OFF: Flags = { paymentsLive: false, emailLive: false }
let cached: Flags | null = null
let inflight: Promise<Flags> | null = null
const listeners = new Set<(f: Flags) => void>()

function stored(): Flags {
  if (cached) return cached
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null
    if (raw) return { ...OFF, ...JSON.parse(raw) }
  } catch {}
  return OFF
}

function load(): Promise<Flags> {
  if (!inflight) {
    inflight = fetch('/api/config', { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : Promise.reject(new Error('config'))))
      .then((f: Flags) => {
        cached = { paymentsLive: Boolean(f.paymentsLive), emailLive: Boolean(f.emailLive) }
        try { localStorage.setItem(KEY, JSON.stringify(cached)) } catch {}
        listeners.forEach(l => l(cached!))
        return cached
      })
      .catch(() => { inflight = null; return stored() })
  }
  return inflight
}

export function useFlags(): Flags {
  const [f, setF] = useState<Flags>(cached ?? OFF)
  useEffect(() => {
    setF(stored())
    listeners.add(setF)
    load()
    return () => { listeners.delete(setF) }
  }, [])
  return f
}
