'use client'

// The Business App's outer frame: covers the guest app's chrome, registers
// the /biz service worker, and shows the thin offline bar. Each screen's
// layout (sidebar or tabs) comes from app/biz/biz-ui.tsx.
import { useEffect } from 'react'
import { OfflineBar } from '@/components/ui'

export default function BizShell({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('/biz-sw.js', { scope: '/biz' }).catch(() => {})
  }, [])
  return (
    <div className="ui" style={{ position: 'fixed', inset: 0, zIndex: 50, overflowY: 'auto', background: 'var(--bg)', color: 'var(--ink)' }}>
      <OfflineBar text="Offline · showing today’s bookings and guest list. Getting paid needs signal." />
      {children}
    </div>
  )
}
