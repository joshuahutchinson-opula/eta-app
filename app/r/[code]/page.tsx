// app/r/[code]/page.tsx — the Bring Your Crew invite landing page (Spec 2):
// "Jordan invited you: get 200 bonus points" and Sign up. Opening it
// remembers the code on this phone (through onboarding and app restarts, for
// 30 days; the last link opened wins); it's applied at sign-up.
'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { rememberLink } from '@/lib/auth-flow'
import Price from '@/components/Price'
import { LandingCard, LandingSkeleton } from '@/components/LandingCard'
import { Avatar, Button, useWide } from '@/components/ui'

interface Invite { code: string; inviter: string; friendBonus: number; qualifySpendCents: number }

export default function InvitePage({ params }: { params: { code: string } }) {
  const [invite, setInvite] = useState<Invite | null>(null)
  const [missing, setMissing] = useState(false)
  const wide = useWide()

  useEffect(() => {
    fetch(`/api/referrals/invite/${encodeURIComponent(params.code)}`)
      .then(r => (r.ok ? r.json() : Promise.reject()))
      .then((i: Invite) => { setInvite(i); rememberLink({ referralCode: i.code }) })
      .catch(() => setMissing(true))
  }, [params.code])

  if (wide) {
    if (missing) return (
      <LandingCard spot="sevenMile" eyebrow="Bring your crew" title="We can’t find that code">
        <p className="ld-text">The link may be mistyped or out of date. You can still join ETA.</p>
        <Button variant="main" size="lg" href="/login">Sign up</Button>
      </LandingCard>
    )
    if (!invite) return <LandingSkeleton />
    return (
      <LandingCard spot="ricks" eyebrow={`eta.app/r/${invite.code}`} title={`${invite.inviter} invited you: get ${invite.friendBonus} bonus points`}>
        <p className="ld-text">Join with {invite.inviter}’s link and spend your first <Price usd={invite.qualifySpendCents / 100} className="" /> from your ETA Wallet. The {invite.friendBonus} points are yours.</p>
        <div className="ld-who"><Avatar name={invite.inviter} size={32} /><span>Code {invite.code} is saved in this browser.</span></div>
        <Button variant="main" size="lg" href={`/login?ref=${encodeURIComponent(invite.code)}`}>Sign up and get {invite.friendBonus} points</Button>
      </LandingCard>
    )
  }

  return (
    <main style={{ maxWidth: 440, margin: '0 auto', padding: '48px 20px', textAlign: 'center' }}>
      {invite ? (
        <>
          <h1 style={{ fontSize: 26, fontWeight: 700, marginBottom: 12 }}>{invite.inviter} invited you: get {invite.friendBonus} bonus points</h1>
          <p style={{ color: 'var(--label-secondary)', marginBottom: 28 }}>
            Join ETA, the Jamaica app. Spend your first ${invite.qualifySpendCents / 100} from your ETA Wallet and the {invite.friendBonus} points are yours.
          </p>
          <Link className="btn btn-primary" href={`/login?ref=${encodeURIComponent(invite.code)}`}>Sign up</Link>
          <p style={{ fontSize: 13, color: 'var(--label-secondary)', marginTop: 16 }}>Code {invite.code} is saved on this phone.</p>
        </>
      ) : missing ? (
        <>
          <h1 style={{ fontSize: 22, fontWeight: 700, marginBottom: 12 }}>We can’t find that code</h1>
          <Link className="btn btn-primary" href="/login">Sign up</Link>
        </>
      ) : (
        <p style={{ color: 'var(--label-secondary)' }}>Loading…</p>
      )}
    </main>
  )
}
