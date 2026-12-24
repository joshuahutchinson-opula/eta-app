// app/photospot/page.tsx — Photo spots in the selected town
// (docs/mockups/redesign/GuestWebSpots.dc.html): filter by best time, tall
// video tiles (photos when a spot has no video). Two columns on a phone,
// three from 900 px.
'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import Img from '@/components/Img'
import SmartVideo from '@/components/SmartVideo'
import { useRegion } from '@/components/RegionProvider'
import { Chip, Chips, EmptyState, ErrorBox, Skeleton } from '@/components/ui'

interface Spot { id: string; name: string; description: string; bestTime: string; officialPhoto: string; videos: string[] }

export default function PhotoSpotsPage() {
  const { city, town, ready } = useRegion()
  const [spots, setSpots] = useState<Spot[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [time, setTime] = useState<string | null>(null)

  const load = () => {
    setFailed(false); setSpots(null)
    fetch(`/api/photospots?city=${city}`).then(r => { if (!r.ok) throw new Error(); return r.json() }).then(d => setSpots(Array.isArray(d) ? d : [])).catch(() => setFailed(true))
  }
  useEffect(() => { if (ready) load() }, [ready, city]) // eslint-disable-line react-hooks/exhaustive-deps

  const times = useMemo(() => Array.from(new Set((spots ?? []).map(s => s.bestTime).filter(Boolean))), [spots])
  const shown = (spots ?? []).filter(s => !time || s.bestTime === time)

  return (
    <main className="xe">
      <div className="gw-page">
        <div className="xr-head">
          <div>
            <h1 className="xe-h1">Photo spots</h1>
            <p className="xe-line">The places worth the trip, with the best time to go. Check in on your phone to collect them in your passport.</p>
          </div>
          {times.length > 1 && (
            <Chips label="Best time">
              <Chip on={!time} onClick={() => setTime(null)}>All</Chip>
              {times.map(x => <Chip key={x} on={time === x} onClick={() => setTime(x)}>{x}</Chip>)}
            </Chips>
          )}
        </div>
        {failed ? <ErrorBox onRetry={load} />
          : spots === null ? <div className="xsp-grid">{[0, 1, 2].map(i => <Skeleton key={i} h={480} r={22} />)}</div>
          : shown.length === 0 ? <EmptyState icon="camera" title={`No photo spots in ${town.name} yet`} />
          : (
            <div className="xsp-grid">
              {shown.map(s => (
                <Link key={s.id} href={`/photospot/${s.id}`} className="xsp-tile">
                  {s.videos[0] ? <SmartVideo src={s.videos[0]} poster={s.officialPhoto} alt={s.name} /> : <Img src={s.officialPhoto} alt={s.name} width={600} height={900} sizes="(min-width: 900px) 33vw, 50vw" />}
                  <span className="wh-shade" />
                  <span className="wh-tag">{s.videos.length ? '▶ Video' : 'Photos'}</span>
                  <span className="wh-hero-t"><b>{s.name}</b><small>Best time · {s.bestTime}</small></span>
                </Link>
              ))}
            </div>
          )}
      </div>
    </main>
  )
}
