// components/SafeImg.tsx — a plain <img> that removes itself when the photo
// fails to load, so the tinted box behind it shows instead of a broken image.
// Also catches a failure that happened before hydration.
'use client'

import { useEffect, useRef, useState } from 'react'

export default function SafeImg({ src, alt, style, loading = 'lazy' }: { src: string; alt: string; style?: React.CSSProperties; loading?: 'lazy' | 'eager' }) {
  const ref = useRef<HTMLImageElement>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (el && el.complete && el.naturalWidth === 0) setFailed(true)
  }, [src])
  if (failed) return null
  return <img ref={ref} src={src} alt={alt} loading={loading} style={style} onError={() => setFailed(true)} />
}
