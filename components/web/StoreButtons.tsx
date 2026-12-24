// components/web/StoreButtons.tsx — Sign in plus the App Store and Google
// Play buttons, which stand where "Get the App" used to. Store links come from
// lib/store-links.ts; until one is set its button reads "Coming soon" and
// opens the waitlist.
import Link from 'next/link'
import { STORE_LINKS } from '@/lib/store-links'

const PHONE = (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><rect x="6" y="2.5" width="12" height="19" rx="2.5" /><path d="M11 18.5h2" /></svg>
)

export function StoreButton({ store, size = 'md' }: { store: 'ios' | 'android'; size?: 'sm' | 'md' }) {
  const href = STORE_LINKS[store]
  const name = store === 'ios' ? 'App Store' : 'Google Play'
  const small = href ? (store === 'ios' ? 'Download on the' : 'Get it on') : 'Coming soon'
  const inner = <>{PHONE}<span><small>{small}</small><b>{name}</b></span></>
  const cls = `w-store ${size}${href ? '' : ' soon'}`
  return href
    ? <a href={href} className={cls} target="_blank" rel="noopener noreferrer">{inner}</a>
    : <Link href="/web/get-the-app#waitlist" className={cls} aria-label={`${name}: coming soon, join the waitlist`}>{inner}</Link>
}

/** Sign in, App Store, Google Play: the website's call to action. */
export default function StoreButtons({ size = 'md', signIn = true, next = '/' }: { size?: 'sm' | 'md'; signIn?: boolean; next?: string }) {
  return (
    <div className={`w-stores ${size}`}>
      {signIn && <Link href={`/login?next=${encodeURIComponent(next)}`} className={`w-btn w-btn-primary ${size === 'sm' ? 'w-btn-sm' : ''}`}>Sign in</Link>}
      <StoreButton store="ios" size={size} />
      <StoreButton store="android" size={size} />
    </div>
  )
}

export const storesLive = () => Boolean(STORE_LINKS.ios || STORE_LINKS.android)
