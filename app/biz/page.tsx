'use client'

// ETA Business home: the businesses you work at (straight to Today if
// there's only one), joining, and the ETA team's queue for admins.
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { getCurrentUser } from '@/lib/auth-client'
import { errorText } from '@/lib/errors'
import Icon from '@/lib/icons'
import { Avatar, Button, EmptyState, ErrorBox, List, ListRow, SkeletonList, StatusTag } from '@/components/ui'
import { apiJson, type Business } from './biz-client'
import { stateTag } from './listing-lib'

const ROLE: Record<string, string> = { OWNER: 'Owner', MANAGER: 'Manager', STAFF: 'Staff', DOOR: 'Door' }

export default function BizHome() {
  const router = useRouter()
  const [data, setData] = useState<{ admin: boolean; businesses: Business[] } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const load = () => apiJson<{ admin: boolean; businesses: Business[] }>('/api/biz/businesses').then(d => {
    if (d.businesses.length === 1 && !d.admin && d.businesses[0].state !== 'REMOVED') router.replace(`/biz/${d.businesses[0].id}`)
    else setData(d)
  }).catch(e => setError(errorText(e, 'en')))
  useEffect(() => {
    if (!getCurrentUser()) { router.replace('/login?next=/biz'); return }
    void load()
  }, [router]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="biz-phone-main" style={{ maxWidth: 560, paddingTop: 40, gap: 18 }}>
      <div className="ui-stack" style={{ gap: 6 }}>
        <span className="ui-eyebrow">ETA Business</span>
        <h1 className="ui-t1 biz-h1">Get paid, run bookings and the door</h1>
      </div>
      {error && <ErrorBox text={error} onRetry={() => { setError(null); void load() }} />}
      {!data && !error && <SkeletonList rows={3} />}
      {data && (
        <>
          {data.businesses.length > 0
            ? <List lift>{data.businesses.map(b => {
                const t = stateTag(b.state)
                return <ListRow key={b.id} lead={<Avatar name={b.name} src={b.images[0]} size={44} />} title={b.name} sub={ROLE[b.role ?? ''] ?? 'Team'} trail={<StatusTag tone={t.tone}>{t.text}</StatusTag>} chevron href={`/biz/${b.id}`} />
              })}</List>
            : <EmptyState icon="marketplace" title="You’re not on a business team yet" text="Put your business on ETA, or ask your boss to add you with your ETA email." />}
          {data.admin && <ListRow lead={<span className="biz-menu-ic"><Icon name="shield" size={18} /></span>} title="ETA admin" sub="The work queue" chevron href="/biz/admin" className="ui-card lift" />}
          <Button size="xl" icon="plus" variant={data.businesses.length ? 'quiet' : 'main'} href="/biz/apply">Put my business on ETA</Button>
          <Button variant="plain" href="/">Back to your guest account</Button>
        </>
      )}
    </div>
  )
}
