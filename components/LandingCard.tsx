// components/LandingCard.tsx — the web (900 px and wider) layout of a shared
// link's landing page (invite /r, trip /trips/join, hotel /p): a photo with
// the eyebrow and headline, the offer, who's behind it, and one button.
// Phones keep each page's own layout.
'use client'

import type { ReactNode } from 'react'
import Img from '@/components/Img'
import { Skeleton } from '@/components/ui'
import { spotMedia, type SpotKey } from '@/lib/spot-media'

export function LandingCard({ spot, eyebrow, title, children }: { spot: SpotKey; eyebrow: ReactNode; title: ReactNode; children: ReactNode }) {
  return (
    <main className="ld-web">
      <article className="ld-card">
        <div className="ld-hero">
          <Img src={spotMedia(spot).photo} alt="" width={900} height={520} sizes="460px" priority />
          <div className="ld-hero-text">
            <p className="ld-eyebrow">{eyebrow}</p>
            <h1 className="ld-title">{title}</h1>
          </div>
        </div>
        <div className="ld-body">{children}</div>
      </article>
    </main>
  )
}

export function LandingSkeleton() {
  return (
    <main className="ld-web">
      <article className="ld-card" aria-busy="true">
        <Skeleton h={260} r={0} />
        <div className="ld-body"><Skeleton h={16} /><Skeleton h={16} w="70%" /><Skeleton h={52} r={14} /></div>
      </article>
    </main>
  )
}
