'use client'

// Booking request (redesign "Booking request"): one booking on a phone —
// who, when, party, note, payment and the cancellation rule — with Accept,
// Suggest a time and Decline. On the web the same detail is the Calendar's
// side panel.
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { errorText } from '@/lib/errors'
import Icon from '@/lib/icons'
import { EmptyState, ErrorBox, NoAccess, Skeleton } from '@/components/ui'
import { apiJson, useBiz } from '../../../biz-ui'
import { BookingDetail, type CalBooking } from '../../../calendar-lib'

export default function BookingScreen({ params }: { params: { id: string; bookingId: string } }) {
  const { biz, can } = useBiz()
  const router = useRouter()
  const [b, setB] = useState<CalBooking | null | undefined>(undefined)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setError(null)
    // The bookings list has no single-booking read; look a month back and six ahead.
    const from = new Date(Date.now() - 31 * 86400000).toISOString()
    const to = new Date(Date.now() + 183 * 86400000).toISOString()
    const r = await apiJson<{ bookings: CalBooking[] }>(`/api/vendor-app/vendors/${params.id}/bookings?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`)
    setB(r.bookings.find(x => x.id === params.bookingId) ?? null)
  }, [params.id, params.bookingId])

  useEffect(() => { if (biz && can('bookings')) load().catch(e => setError(errorText(e, 'en'))) }, [biz, can, load])

  if (!biz) return null
  if (!can('bookings')) return <NoAccess />
  const back = `/biz/${params.id}/calendar`
  return (
    <div className="ui-stack" style={{ maxWidth: 560, gap: 16 }}>
      <Link href={back} className="ui-iconbtn" aria-label="Back"><Icon name="back" size={19} /></Link>
      {error && <ErrorBox text={error} onRetry={() => load().catch(e => setError(errorText(e, 'en')))} />}
      {b === undefined && !error && <><Skeleton h={64} r={16} /><Skeleton h={260} r={16} /></>}
      {b === null && <EmptyState icon="calendar" title="Booking not found" text="It may have been cancelled, or it’s more than six months away." />}
      {b && <BookingDetail vendorId={params.id} b={b} onDone={() => router.push(back)} />}
    </div>
  )
}
