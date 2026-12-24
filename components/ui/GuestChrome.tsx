// components/ui/GuestChrome.tsx — puts the guest web top bar above, and the
// footer below, every guest page from 900 px wide. The business app (/biz),
// the public website (/web, its own look), the first questions and dev pages
// leave it out; full-height pages (the map, search, stories, shared links,
// sign-in and system pages) leave out only the footer.
'use client'

import type { ReactNode } from 'react'
import { usePathname } from 'next/navigation'
import { GuestTopBar } from './GuestTopBar'
import { GuestFooter } from './GuestFooter'

const NO_CHROME = [/^\/biz(\/|$)/, /^\/web(\/|$)/, /^\/dev(\/|$)/, /^\/onboarding(\/|$)/]
const NO_FOOTER = [/^\/explore/, /^\/experiences\/browse/, /^\/login/, /^\/register/, /^\/forgot-password/, /^\/reset-password/, /^\/search/, /^\/stories/,
  /^\/r\//, /^\/p\//, /^\/v\//, /^\/trips\/join/, /^\/live\//, /^\/verify-email/, /^\/account\/not-me/, /^\/account\/data/, /^\/arrival/]

export function guestChrome(pathname: string): { bar: boolean; footer: boolean } {
  const bar = !NO_CHROME.some(r => r.test(pathname))
  return { bar, footer: bar && !NO_FOOTER.some(r => r.test(pathname)) }
}

export function GuestChrome({ children }: { children: ReactNode }) {
  const pathname = usePathname() ?? '/'
  const { bar, footer } = guestChrome(pathname)
  return (
    <>
      {bar && <GuestTopBar />}
      {children}
      {footer && <GuestFooter />}
    </>
  )
}
