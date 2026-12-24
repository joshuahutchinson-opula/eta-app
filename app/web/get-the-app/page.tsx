// app/web/get-the-app/page.tsx — Get ETA: three ways in, one account
// (docs/mockups/redesign/SiteGetApp.dc.html). On the web: Sign in or sign up
// (then the three first questions). iPhone and Android: the store buttons,
// which read "Coming soon" and keep the waitlist below until the store links
// are set in lib/store-links.ts. Then "Web or app?": what each does.
// Screenshots in /public/web/screens are captures of the app.
import type { Metadata } from 'next'
import Link from 'next/link'
import WaitlistForm from '@/components/web/WaitlistForm'
import { StoreButton, storesLive } from '@/components/web/StoreButtons'
import { getServerLang } from '@/lib/i18n-server'
import { spotMedia } from '@/lib/spot-media'
import { t } from '@/lib/i18n'

export const metadata: Metadata = {
  title: 'Get ETA',
  description: 'Three ways in, one account. Start on the web today; your trip, wallet and points follow you to the ETA app on your phone.'
}

const STEPS: Array<[string, string]> = [
  ['The website', 'Sign in'],
  ['Log in or sign up', 'Apple, Google or email code'],
  ['Visiting, or home?', 'Question 1'],
  ['When are you here?', 'Question 2'],
  ['What’s the vibe?', 'Question 3'],
  ['Your Home', 'Signed in']
]

const COMPARE: Array<{ feature: string; web: boolean }> = [
  { feature: 'Browse places, experiences, photo spots and guides', web: true },
  { feature: 'Plan a day and share it', web: true },
  { feature: 'Book experiences and tables, buy tickets', web: true },
  { feature: 'Top up your wallet, split with your crew', web: true },
  { feature: 'Points, rewards and your passport', web: true },
  { feature: 'Pay at the counter with Scan & Pay', web: false },
  { feature: 'Live ticket QR at the door', web: false },
  { feature: 'Explore mode and check-ins', web: false },
  { feature: 'Offline access to your booked trip', web: false }
]

export default function GetTheAppPage() {
  const lang = getServerLang()
  const live = storesLive()
  return (
    <div className="w-container">
      <section style={{ padding: '56px 0 0', maxWidth: 760 }}>
        <p className="w-eyebrow">Get ETA</p>
        <h1 className="w-page-title" style={{ fontSize: 64, lineHeight: 1.02 }}>Three ways in. One account.</h1>
        <p className="w-page-dek">Start on the web today. Your trip, wallet and points follow you to the app on your phone.</p>
      </section>

      <section className="w-ways">
        <article className="w-way">
          <div className="w-way-media">
            <img src={spotMedia('sevenMile').photo} alt="" />
            <span className="w-way-chip"><b>ETA</b><span><strong>Your trip, in your browser</strong><small>Book, pay and plan</small></span></span>
          </div>
          <div className="w-way-body">
            <p className="w-eyebrow">On the web</p>
            <h2>Sign in or sign up</h2>
            <p className="w-muted">Book, pay from your wallet, plan with your crew and track your trip, right here in your browser. New here? Three quick questions and you’re set.</p>
            <Link href="/login?mode=signup&next=/" className="w-btn w-btn-primary w-way-go">Sign in or sign up →</Link>
          </div>
        </article>
        <article className="w-way">
          <div className="w-way-media phones">
            <img src="/web/screens/home.png" alt="ETA Home on iPhone" />
            <img src="/web/screens/experiences.png" alt="ETA Experiences on iPhone" />
          </div>
          <div className="w-way-body">
            <p className="w-eyebrow">iPhone</p>
            <h2>The ETA app on iPhone</h2>
            <p className="w-muted">Scan &amp; Pay at the counter, live tickets at the door, and the Explore map that lifts the fog as you walk.</p>
            <StoreButton store="ios" />
            {!live && <p className="w-faint w-way-note">Coming soon · we’ll email you when it’s live</p>}
          </div>
        </article>
        <article className="w-way">
          <div className="w-way-media phones">
            <img src="/web/screens/marketplace.png" alt="ETA Market on Android" />
            <img src="/web/screens/vendor.png" alt="A place on ETA, on Android" />
          </div>
          <div className="w-way-body">
            <p className="w-eyebrow">Android</p>
            <h2>The ETA app on Android</h2>
            <p className="w-muted">The same app, same account and same wallet. Sign in on your phone and your trip is already there.</p>
            <StoreButton store="android" />
            {!live && <p className="w-faint w-way-note">Coming soon · we’ll email you when it’s live</p>}
          </div>
        </article>
      </section>

      <section className="w-steps" aria-label="What happens after Sign in">
        <ol>
          {STEPS.map(([h, s]) => <li key={h}><b>{h}</b><small>{s}</small></li>)}
        </ol>
        <p className="w-faint" style={{ fontSize: 14 }}>What happens after Sign in.</p>
      </section>

      {!live && (
        <section id="waitlist" className="w-section" style={{ paddingBottom: 0, maxWidth: 640 }}>
          <h2 className="w-section-title" style={{ marginBottom: 8 }}>{t(lang, 'app.title')}</h2>
          <p className="w-muted" style={{ marginBottom: 20 }}>{t(lang, 'app.dek')}</p>
          <WaitlistForm type="traveler" source="get-the-app" label={t(lang, 'app.email')} placeholder={t(lang, 'app.email')} button={t(lang, 'app.join')} success={t(lang, 'app.joined')} />
        </section>
      )}

      <section className="w-section">
        <h2 className="w-section-title" style={{ marginBottom: 20 }}>Web or app?</h2>
        <table className="w-compare">
          <thead>
            <tr><th scope="col"><span className="w-sr">Feature</span></th><th scope="col">ETA on the web</th><th scope="col">The app</th></tr>
          </thead>
          <tbody>
            {COMPARE.map(row => (
              <tr key={row.feature}>
                <th scope="row">{row.feature}</th>
                <td className={row.web ? 'yes' : 'phone'}>{row.web ? <>✓<span className="w-sr">Yes</span></> : 'On your phone'}</td>
                <td className="yes">✓<span className="w-sr">Yes</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  )
}
