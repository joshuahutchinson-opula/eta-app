// app/biz — ETA Business (Spec 7): the second app, for vendors, promoters,
// partner properties and the ETA team. Same server, database and accounts as
// the guest app; its own install (manifest scope /biz) and offline cache.
import type { Metadata, Viewport } from 'next'
import BizShell from './BizShell'

export const metadata: Metadata = {
  title: 'ETA Business',
  description: 'Get paid, run bookings and the door.',
  manifest: '/biz.webmanifest',
  appleWebApp: { capable: true, title: 'ETA Business', statusBarStyle: 'black-translucent' },
}

export const viewport: Viewport = { themeColor: '#0F0E0C' }

export default function BizLayout({ children }: { children: React.ReactNode }) {
  return <BizShell>{children}</BizShell>
}
