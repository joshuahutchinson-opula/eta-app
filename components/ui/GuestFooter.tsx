// components/ui/GuestFooter.tsx — the guest web footer (900 px and wider).
'use client'

import Link from 'next/link'
import { useRegion } from '@/components/RegionProvider'
import { useCurrency } from '@/lib/currency'
import { useLang } from '@/lib/i18n-client'

const LANG_NAME = { en: 'English', es: 'Español', de: 'Deutsch', fr: 'Français' } as const

export function GuestFooter() {
  const { town } = useRegion()
  const { currency } = useCurrency()
  const { lang } = useLang()
  const cur = currency === 'JMD' ? 'J$' : 'US$'
  return (
    <footer className="gw-foot ui">
      <div className="gw-foot-in">
        <div className="gw-foot-cols">
          <div>
            <b style={{ fontSize: 30, fontWeight: 900, color: 'var(--rum-text)', letterSpacing: '-.04em' }}>ETA</b>
            <p className="ui-small" style={{ margin: '8px 0 16px', fontSize: 14, maxWidth: 260 }}>Jamaica, the way locals do it. Pay, earn and plan in one place.</p>
            <div className="ui-hstack" style={{ flexWrap: 'wrap', gap: 8 }}>
              <Link href="/web/get-the-app" className="ui-btn outline sm">Get the app</Link>
              <Link href="/profile" className="ui-btn outline sm">{LANG_NAME[lang]} · {cur}</Link>
            </div>
          </div>
          <nav aria-label="Explore">
            <h4>Explore</h4>
            <Link href="/">Home</Link>
            <Link href="/experiences">Experiences</Link>
            <Link href="/marketplace">Market</Link>
            <Link href="/events">Events</Link>
            <Link href="/web/photo-spots">Photo spots</Link>
            <Link href="/web/guides">Guides</Link>
            <Link href="/web/best">Best of {town.name}</Link>
          </nav>
          <nav aria-label="Your trip">
            <h4>Your trip</h4>
            <Link href="/trips">Trips</Link>
            <Link href="/bookings">Bookings</Link>
            <Link href="/saved">Saved</Link>
            <Link href="/wallet">Wallet</Link>
            <Link href="/rewards">Rewards</Link>
            <Link href="/profile">Bring your crew</Link>
          </nav>
          <nav aria-label="Help">
            <h4>Help</h4>
            <Link href="/safety">Safety</Link>
            <Link href="/policies/cancellation">Cancellation policy</Link>
            <Link href="/profile">Report a problem</Link>
            <a href="mailto:hello@etajamaica.com">Contact us</a>
          </nav>
          <nav aria-label="ETA">
            <h4>ETA</h4>
            <Link href="/web/for-vendors">For businesses</Link>
            <Link href="/web/get-the-app">Get the app</Link>
            <Link href="/terms">Terms</Link>
            <Link href="/privacy">Privacy</Link>
            <Link href="/vendor-agreement">Vendor agreement</Link>
          </nav>
        </div>
        <div className="gw-foot-base ui-small"><span>© {new Date().getFullYear()} ETA Jamaica</span><span>Prices shown in {cur} · you choose in Settings</span></div>
      </div>
    </footer>
  )
}
