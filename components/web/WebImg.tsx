// components/web/WebImg.tsx — a plain <img> for the web cards that removes
// itself when the photo fails to load, so the card's tinted media box shows
// instead of a broken image. Also catches a failure that happened before
// hydration.
'use client'

import { useEffect, useRef, useState } from 'react'

export default function WebImg({ src, alt, style }: { src: string; alt: string; style?: React.CSSProperties }) {
  const ref = useRef<HTMLImageElement>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (el && el.complete && el.naturalWidth === 0) setFailed(true)
  }, [src])
  if (failed) return null
  return <img ref={ref} src={src} alt={alt} loading="lazy" style={style} onError={() => setFailed(true)} />
}
