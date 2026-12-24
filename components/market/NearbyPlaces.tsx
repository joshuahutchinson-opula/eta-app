// components/market/NearbyPlaces.tsx — "Around <place>" / "Nearby" on wide
// pages (a stay, a photo spot): the three closest live places to a point,
// with B.O.N, minutes away and Save.
'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import Img from '@/components/Img'
import { SaveHeart } from '@/components/home/bits'
import { useLabels } from '@/lib/labels'
import { haversineKm } from '@/lib/routing'

interface Near { id: string; name: string; category: string; neighborhood: string | null; lat: number | null; lng: number | null; images?: string[]; isPremium?: boolean }

export default function NearbyPlaces({ city, at, exclude, title }: { city: string; at: { lat: number; lng: number }; exclude?: string; title: string }) {
  const labels = useLabels()
  const [near, setNear] = useState<Array<Near & { km: number }>>([])
  useEffect(() => {
    let off = false
    fetch(`/api/vendors?city=${city}`).then(r => (r.ok ? r.json() : [])).then((d: Near[]) => {
      if (off || !Array.isArray(d)) return
      setNear(d.filter(v => v.lat != null && v.lng != null && v.name !== exclude)
        .map(v => ({ ...v, km: haversineKm(at, { lat: v.lat!, lng: v.lng! }) }))
        .sort((a, b) => a.km - b.km).slice(0, 3))
    }).catch(() => {})
    return () => { off = true }
  }, [city, at.lat, at.lng, exclude]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!near.length) return null
  return (
    <section>
      <h2 className="xe-h2">{title}</h2>
      <div className="xs-grid">
        {near.map(v => (
          <Link key={v.id} href={`/vendor/${v.id}`} className="wh-place">
            <span className="wh-place-img">
              {v.images?.[0] && <Img src={v.images[0]} alt="" width={600} height={420} sizes="260px" />}
              {v.isPremium && <span className="wh-badge">★ B.O.N</span>}
              <span className="mkw-min">{Math.max(1, Math.round(v.km * 12))} min</span>
              <SaveHeart kind="vendors" id={v.id} className="save-btn xw-heart" size={16} />
            </span>
            <span className="wh-place-t"><b>{v.name}</b><small>{[labels.category(v.category), v.neighborhood].filter(Boolean).join(' · ')}</small></span>
          </Link>
        ))}
      </div>
    </section>
  )
}
