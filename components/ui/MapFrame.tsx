// components/ui/MapFrame.tsx — the rounded frame every map sits in, with
// optional labels pinned on top. The map itself (Mapbox, a route, a static
// image) is the child, so one frame serves Discover, a trip, a stay and the
// live-location page.
'use client'

import type { CSSProperties, ReactNode } from 'react'
import { cls } from './Button'

export interface MapTag { text: ReactNode; top?: number | string; left?: number | string; right?: number | string; bottom?: number | string }

export function MapFrame({ children, height = 320, tags = [], label, className, style }: {
  children?: ReactNode; height?: number | string; tags?: MapTag[]; label: string; className?: string; style?: CSSProperties
}) {
  return (
    <div className={cls('ui-map', className)} style={{ height, ...style }} role="region" aria-label={label}>
      {children ?? <MapPlaceholder />}
      {tags.map((t, i) => (
        <span key={i} className="ui-map-tag" style={{ top: t.top, left: t.left, right: t.right, bottom: t.bottom }}>{t.text}</span>
      ))}
    </div>
  )
}

/** Shown while a map loads, or where no map key is set: land, sea and roads, no spinner. */
export function MapPlaceholder() {
  return (
    <svg viewBox="0 0 400 260" preserveAspectRatio="xMidYMid slice" width="100%" height="100%" aria-hidden="true" style={{ position: 'absolute', inset: 0 }}>
      <rect width="400" height="260" fill="#CFE3EE" />
      <path d="M0 70 C80 40 140 90 220 60 S360 30 400 50 V260 H0 Z" fill="#E4EDE1" />
      <path d="M20 240 C90 180 160 200 230 150 S340 120 390 80" stroke="#fff" strokeWidth="6" fill="none" strokeLinecap="round" />
      <path d="M60 260 C110 210 140 140 210 120" stroke="#fff" strokeWidth="4" fill="none" strokeLinecap="round" />
    </svg>
  )
}
