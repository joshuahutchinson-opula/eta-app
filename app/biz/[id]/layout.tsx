'use client'

// Every screen of one business shares its details, the requests badge and
// the frame (sidebar from 900 px, five tabs below).
import { BizFrame, BizProvider } from '../biz-ui'

export default function BusinessLayout({ params, children }: { params: { id: string }; children: React.ReactNode }) {
  return (
    <BizProvider id={params.id}>
      <BizFrame>{children}</BizFrame>
    </BizProvider>
  )
}
