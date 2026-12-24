// components/ui/useMe.ts — the signed-in member on this device, kept in step
// with sign-in, sign-out and points/wallet changes.
'use client'

import { useEffect, useState } from 'react'
import { AUTH_EVENT, USER_EVENT, getCurrentUser, type CurrentUser } from '@/lib/auth-client'

export function useMe(): { me: CurrentUser | null; ready: boolean } {
  const [me, setMe] = useState<CurrentUser | null>(null)
  const [ready, setReady] = useState(false)
  useEffect(() => {
    const read = () => { setMe(getCurrentUser()); setReady(true) }
    read()
    window.addEventListener(AUTH_EVENT, read)
    window.addEventListener(USER_EVENT, read)
    window.addEventListener('storage', read)
    return () => {
      window.removeEventListener(AUTH_EVENT, read)
      window.removeEventListener(USER_EVENT, read)
      window.removeEventListener('storage', read)
    }
  }, [])
  return { me, ready }
}

/** True from 900 px wide: guest pages use the web top bar, business pages the sidebar. */
export function useWide(): boolean {
  const [wide, setWide] = useState(false)
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 900px)')
    const set = () => setWide(mq.matches)
    set()
    mq.addEventListener('change', set)
    return () => mq.removeEventListener('change', set)
  }, [])
  return wide
}
