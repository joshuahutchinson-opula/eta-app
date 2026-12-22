'use client'

// The Business App's frame: covers the guest app's chrome, registers the
// /biz service worker, and shows a plain banner when there's no signal.
import { useEffect, useState } from 'react'

export default function BizShell({ children }: { children: React.ReactNode }) {
  const [online, setOnline] = useState(true)
  useEffect(() => {
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('/biz-sw.js', { scope: '/biz' }).catch(() => {})
    const set = () => setOnline(navigator.onLine)
    set()
    window.addEventListener('online', set)
    window.addEventListener('offline', set)
    return () => { window.removeEventListener('online', set); window.removeEventListener('offline', set) }
  }, [])
  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 50, overflowY: 'auto', background: 'var(--system-bg)', color: 'var(--label-primary)' }}>
      {!online && (
        <div role="status" style={{ position: 'sticky', top: 0, zIndex: 2, background: '#3A2E00', color: '#FFD60A', padding: '10px 16px', fontSize: 14, fontWeight: 600 }}>
          No signal. Today’s bookings and payments shown are saved on this phone; new payments need signal.
        </div>
      )}
      <div style={{ maxWidth: 560, margin: '0 auto', padding: '20px 16px 48px' }}>{children}</div>
    </div>
  )
}
