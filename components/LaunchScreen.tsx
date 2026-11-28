// components/LaunchScreen.tsx — the logo splash, on a cold app start only.
// app/layout.tsx's first-paint script adds .no-splash when this tab has
// already launched (sessionStorage) or the app was opened on a deep link
// (an event, vendor, QR card, notification — anything but a bare "/"), so
// it never shows there. Otherwise it's hidden as soon as the page is ready,
// and after one second at most (the CSS animation is the safety net).
'use client'

import { useEffect, useState } from 'react'
import { usePathname } from 'next/navigation'
import { useReducedMotion } from '@/lib/motion'

const MAX_MS = 1000

export default function LaunchScreen() {
  // The desktop web app (/web/*) is a website, not an app launch — no splash.
  const isWeb = usePathname()?.startsWith('/web') ?? false
  const reduce = useReducedMotion()
  const [visible, setVisible] = useState(true)
  const [fading, setFading] = useState(false)

  useEffect(() => {
    if (document.documentElement.classList.contains('no-splash')) { setVisible(false); return }
    let done = false
    const hide = () => {
      if (done) return
      done = true
      setFading(true)
      setTimeout(() => setVisible(false), reduce ? 0 : 250)
    }
    // Ready: the page has loaded (or already had by the time we hydrate).
    if (document.readyState === 'complete') requestAnimationFrame(hide)
    else window.addEventListener('load', hide, { once: true })
    const cap = setTimeout(hide, MAX_MS)
    return () => { clearTimeout(cap); window.removeEventListener('load', hide) }
  }, [reduce])

  if (!visible || isWeb) return null

  return (
    <div
      className="launch-screen"
      aria-hidden
      style={{ opacity: fading ? 0 : 1, transition: reduce ? 'none' : 'opacity 0.25s ease-in-out' }}
    >
      <img src="/logo.png" alt="ETA" style={{ width: '120px', height: 'auto' }} />
    </div>
  )
}
