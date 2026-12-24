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
import VerifyEmailBanner from '@/components/VerifyEmailBanner'

const NO_CHROME = [/^\/biz(\/|$)/, /^\/web(\/|$)/, /^\/dev(\/|$)/, /^\/onboarding(\/|$)/]
const NO_FOOTER = [/^\/explore/, /^\/experiences\/browse/, /^\/login/, /^\/register/, /^\/forgot-password/, /^\/reset-password/, /^\/search/, /^\/stories/,
  /^\/r\//, /^\/p\//, /^\/v\//, /^\/trips\/join/, /^\/live\//, /^\/verify-email/, /^\/account\/not-me/, /^\/account\/data/, /^\/arrival/]

export function guestChrome(pathname: string): { bar: boolean; footer: boolean } {
  const bar = !NO_CHROME.some(r => r.test(pathname))
  return { bar, footer: bar && !NO_FOOTER.some(r => r.test(pathname)) }
}

/** Browse pages use the full 1280 px; the rest read best in one centred column. */
const FULL_WIDTH = [/^\/$/, /^\/experiences(\/browse)?$/, /^\/marketplace/, /^\/events$/, /^\/vendors/, /^\/search/, /^\/saved/, /^\/stories/, /^\/rewards$/, /^\/explore/, /^\/pay/]

export function GuestChrome({ children }: { children: ReactNode }) {
  const pathname = usePathname() ?? '/'
  const { bar, footer } = guestChrome(pathname)
  if (!bar) return <>{children}</>
  return (
    <>
      <GuestTopBar />
      <VerifyEmailBanner web />
      <div className="gw-body" data-width={FULL_WIDTH.some(r => r.test(pathname)) ? 'full' : 'column'}>{children}</div>
      {footer && <GuestFooter />}
    </>
  )
}
