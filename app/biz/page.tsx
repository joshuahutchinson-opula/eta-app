'use client'

// ETA Business home: the businesses you work at (straight to Today if
// there's only one), apply to join, and the ETA team's queue for admins.
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { getCurrentUser } from '@/lib/auth-client'
import { errorText } from '@/lib/errors'
import { apiJson, STATE_TEXT, type Business } from './biz-client'

export default function BizHome() {
  const router = useRouter()
  const [data, setData] = useState<{ admin: boolean; businesses: Business[] } | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (!getCurrentUser()) { router.replace('/login?next=/biz'); return }
    apiJson<{ admin: boolean; businesses: Business[] }>('/api/biz/businesses').then(d => {
      if (d.businesses.length === 1 && !d.admin && d.businesses[0].state !== 'REMOVED') router.replace(`/biz/${d.businesses[0].id}`)
      else setData(d)
    }).catch(e => setError(errorText(e, 'en')))
  }, [router])

  return (
    <main>
      <h1 style={{ fontSize: 30, fontWeight: 800, marginBottom: 4 }}>ETA Business</h1>
      <p style={{ color: 'var(--label-secondary)', marginBottom: 20 }}>Get paid, run bookings and the door.</p>
      {error && <p role="alert" style={{ color: 'var(--error)' }}>{error}</p>}
      {data?.admin && <Link href="/biz/admin" className="btn btn-primary" style={{ display: 'block', textAlign: 'center', marginBottom: 16, textDecoration: 'none' }}>ETA team queue</Link>}
      {data?.businesses.map(b => (
        <Link key={b.id} href={`/biz/${b.id}`} className="card" style={{ display: 'block', padding: 16, marginBottom: 10, textDecoration: 'none', color: 'inherit' }}>
          <div style={{ fontWeight: 700, fontSize: 17 }}>{b.name}</div>
          <div style={{ fontSize: 13, color: 'var(--label-secondary)' }}>{b.role?.toLowerCase()} · {STATE_TEXT[b.state]}</div>
        </Link>
      ))}
      {data && !data.businesses.length && <p style={{ margin: '12px 0', color: 'var(--label-secondary)' }}>You’re not on a business team yet. Apply below, or ask your boss to add you with your ETA email.</p>}
      <Link href="/biz/apply" className="btn" style={{ display: 'block', textAlign: 'center', marginTop: 16, textDecoration: 'none' }}>Put my business on ETA</Link>
    </main>
  )
}
