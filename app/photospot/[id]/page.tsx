// app/photospot/[id]/page.tsx
'use client'

import ComingSoon from '@/components/ComingSoon'
import { useFlags } from '@/lib/flags-client'
import { useEffect, useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import Icon from '@/lib/icons'
import { getCurrentUser } from '@/lib/auth-client'
import { apiJson, uploadPhoto } from '@/lib/api-client'
import PhotoPicker from '@/components/PhotoPicker'
import CheckInButton from '@/components/CheckInButton'
import ErrorState from '@/components/ErrorState'
import { useErrorText, useLang } from '@/lib/i18n-client'
import ReportButton from '@/components/ReportButton'
import BackButton from '@/components/BackButton'
import Img from '@/components/Img'
import Link from 'next/link'
import SmartVideo from '@/components/SmartVideo'
import NearbyPlaces from '@/components/market/NearbyPlaces'
import { directionsUrl } from '@/lib/calendar'
import { Card, useWide } from '@/components/ui'

interface PhotoSpot {
  id: string
  name: string
  description: string
  lat: number
  lng: number
  bestTime: string
  officialPhoto: string
  gallery: string[]
  videos: string[]
  userPhotos: Array<{ id: string; url: string; caption: string | null; likes: number; uploadedBy: string }>
}

export default function PhotoSpotDetailPage() {
  const params = useParams()
  const router = useRouter()
  const [spot, setSpot] = useState<PhotoSpot | null>(null)
  const [loading, setLoading] = useState(true)
  const [showAddSheet, setShowAddSheet] = useState(false)
  const [photo, setPhoto] = useState<File | null>(null)
  const [postError, setPostError] = useState<string | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const { t } = useLang()
  const flags = useFlags()
  const errorText = useErrorText()
  const [caption, setCaption] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [slide, setSlide] = useState(0)
  const wide = useWide()

  useEffect(() => {
    fetchSpot()
  }, [])

  const fetchSpot = async () => {
    setLoading(true)
    setLoadFailed(false)
    try {
      const response = await fetch(`/api/photospots/${params.id}`)
      if (response.status === 404) { setSpot(null); return }
      if (!response.ok) throw new Error()
      const data = await response.json()
      setSpot(data)
    } catch (error) {
      console.error(error)
      setLoadFailed(true)
    } finally {
      setLoading(false)
    }
  }

  const handleAddShotClick = () => {
    const user = getCurrentUser()
    if (!user) {
      alert(t('m.photo.loginToAddShot'))
      router.push('/login')
      return
    }
    setShowAddSheet(true)
  }

  const submitShot = async () => {
    const user = getCurrentUser()
    if (!user) {
      alert(t('m.photo.loginToAddShot'))
      router.push('/login')
      return
    }
    if (!photo) return

    setSubmitting(true)
    setPostError(null)
    try {
      const url = await uploadPhoto(photo, 'moments')
      const newMoment = await apiJson('/api/moments', { method: 'POST', body: { photoSpotId: params.id, url, ...(caption.trim() ? { caption: caption.trim() } : {}) } })

      setSpot(prev => prev
        ? {
            ...prev,
            userPhotos: [
              { id: newMoment.id, url: newMoment.url, caption: newMoment.caption ?? null, likes: newMoment.likes ?? 0, uploadedBy: user.name },
              ...prev.userPhotos
            ]
          }
        : prev)

      setShowAddSheet(false)
      setPhoto(null)
      setCaption('')
    } catch (error) {
      console.error(error)
      setPostError(errorText(error))
    } finally {
      setSubmitting(false)
    }
  }

  if (loading) {
    return (
      <main style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', position: 'relative', zIndex: 1 }}>
        <div style={{ width: '48px', height: '48px', border: '3px solid var(--separator)', borderTopColor: 'var(--rum)', borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} />
      </main>
    )
  }

  if (!spot) {
    return (
      <main style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', position: 'relative', zIndex: 1 }}>
        {loadFailed ? <ErrorState onRetry={fetchSpot} /> : <p style={{ color: 'var(--label-secondary)' }}>{t('m.err.notFound')}</p>}
      </main>
    )
  }

  const images = spot.gallery?.length ? spot.gallery : [spot.officialPhoto]

  if (wide) {
    const dir = directionsUrl({ lat: spot.lat, lng: spot.lng, name: spot.name })
    const tiles = images.slice(1, 4)
    return (
      <main className="xe">
        <div className="gw-page">
          <Link href="/photospot" className="xe-back"><Icon name="chevronLeft" size={16} /> Photo spots</Link>
          <div className="xsp">
            <div className="xsp-media">
              {spot.videos[0] ? <SmartVideo src={spot.videos[0]} poster={spot.officialPhoto} alt={spot.name} /> : <Img src={spot.officialPhoto} alt={spot.name} width={900} height={1400} sizes="35vw" priority />}
            </div>
            <div className="xe-main">
              <div>
                <span className="ui-tag due">Best time · {spot.bestTime}</span>
                <h1 className="xe-h1" style={{ marginTop: 10 }}>{spot.name}</h1>
                <p className="xe-line">{spot.description}</p>
              </div>
              {tiles.length > 0 && <div className="xs-grid">{tiles.map(src => <span key={src} className="xs-room"><Img src={src} alt="" width={600} height={420} sizes="260px" /></span>)}</div>}
              <Card pad className="xev-know">
                <b>Collect it</b>
                <p className="ui-small">Check in when you’re there, on your phone, for points and a passport stamp.</p>
                <CheckInButton target={{ kind: 'photospot', id: spot.id, lat: spot.lat, lng: spot.lng }} />
                <div className="xe-acts">
                  {dir && <a className="ui-btn outline sm" href={dir} target="_blank" rel="noopener noreferrer"><Icon name="navigate" size={14} /> {t('m.nav.directions')}</a>}
                </div>
              </Card>
              <NearbyPlaces city={(spot as { city?: string }).city ?? 'NEGRIL'} at={{ lat: spot.lat, lng: spot.lng }} title="Nearby" />
            </div>
          </div>
        </div>
      </main>
    )
  }

  return (
    <main className="screen-push-in" style={{ minHeight: '100vh', position: 'relative', zIndex: 1, paddingBottom: '80px' }}>
      {/* Back button */}
      <BackButton floating fallback="/experiences?mode=discover" />

      <div style={{ position: 'relative', height: '340px' }}>
        {/* Swipeable gallery; the cover photo leads */}
        <div
          onScroll={e => setSlide(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))}
          style={{ display: 'flex', height: '100%', overflowX: 'auto', scrollSnapType: 'x mandatory', scrollbarWidth: 'none' }}
        >
          {images.map((src, i) => (
            <img
              key={src}
              src={src}
              alt={`${spot.name} — photo ${i + 1}`}
              loading={i === 0 ? 'eager' : 'lazy'}
              style={{ flex: '0 0 100%', width: '100%', height: '100%', objectFit: 'cover', scrollSnapAlign: 'start' }}
            />
          ))}
        </div>
        <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(180deg, transparent 40%, rgba(15,14,12,0.95))', pointerEvents: 'none' }} />
        {images.length > 1 && (
          <span style={{ position: 'absolute', top: '18px', right: '16px', padding: '4px 10px', borderRadius: '999px', background: 'rgba(15,14,12,0.5)', color: 'white', fontSize: '12px', fontWeight: 700, pointerEvents: 'none' }}>
            {slide + 1} / {images.length}
          </span>
        )}
        <div style={{ position: 'absolute', bottom: '14px', left: '14px', right: '14px', pointerEvents: 'none' }}>
          <h1 style={{ fontSize: '28px', fontWeight: 800, color: '#fff' }}>{spot.name}</h1>
          <p style={{ fontSize: '13px', color: 'rgba(255,255,255,0.8)' }}>{spot.description}</p>
          <p style={{ fontSize: '12px', color: 'var(--gold)', marginTop: '4px' }}>Best time: {spot.bestTime}</p>
        </div>
      </div>

      <div style={{ padding: '16px' }}>
        <CheckInButton target={{ kind: 'photospot', id: spot.id, lat: spot.lat, lng: spot.lng }} />

        {spot.videos.length > 0 && (
          <>
            <h2 style={{ fontSize: '17px', fontWeight: 700, marginBottom: '12px' }}>{t('m.photo.videos')}</h2>
            <div style={{ display: 'flex', gap: '10px', overflowX: 'auto', margin: '0 -16px 24px', padding: '0 16px', scrollSnapType: 'x mandatory', scrollbarWidth: 'none' }}>
              {spot.videos.map(src => (
                <video
                  key={src}
                  src={src}
                  poster={src.replace(/\.mp4$/i, '.jpg')}
                  controls
                  playsInline
                  preload="none"
                  style={{ flex: '0 0 auto', width: '160px', height: '284px', objectFit: 'cover', borderRadius: 'var(--radius-lg)', background: '#000', scrollSnapAlign: 'start' }}
                />
              ))}
            </div>
          </>
        )}

        <h2 style={{ fontSize: '17px', fontWeight: 700, marginBottom: '12px' }}>{t('m.photo.userPhotos')}</h2>
        {spot.userPhotos.length === 0 ? (
          <p style={{ color: 'var(--label-secondary)', textAlign: 'center', padding: '40px 0' }}>{t('m.photo.none')}</p>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
            {spot.userPhotos.map(photo => (
              <div key={photo.id} className="polaroid" style={{ position: 'relative' }}>
                <Img src={photo.url} alt={photo.caption || spot.name} width={400} height={240} sizes="50vw" style={{ height: '120px' }} />
                <span style={{ position: 'absolute', top: '6px', right: '6px' }}><ReportButton targetType="MOMENT" targetId={photo.id} tone="light" /></span>
                {photo.caption && (
                  <p className="polaroid-caption">
                    {photo.caption}
                  </p>
                )}
                <p style={{ fontSize: '10px', color: '#666', textAlign: 'center', marginTop: '4px' }}>
                  @{photo.uploadedBy} • {t('m.photo.likes', { n: photo.likes })}
                </p>
              </div>
            ))}
          </div>
        )}

        <button className="btn btn-secondary" style={{ marginTop: '20px' }} onClick={handleAddShotClick} disabled={!flags.emailLive}>
          <Icon name="camera" size={18} />
          {t('m.photo.addShot')}
        </button>
        {!flags.emailLive && <ComingSoon style={{ justifyContent: 'flex-start' }} />}
      </div>

      {/* Add Your Shot sheet */}
      <div className={`bottom-sheet-overlay ${showAddSheet ? 'open' : ''}`} onClick={() => setShowAddSheet(false)} />
      <div className={`bottom-sheet ${showAddSheet ? 'open' : ''}`}>
        <div className="sheet-grabber" />
        <div style={{ padding: '0 20px 20px' }}>
          <h3 style={{ fontSize: '20px', fontWeight: 700, color: 'var(--label-primary)', marginBottom: '16px' }}>{t('m.photo.addShot')}</h3>

          <PhotoPicker file={photo} onChange={setPhoto} />

          <p style={{ fontSize: '13px', fontWeight: 600, color: 'var(--label-secondary)', marginBottom: '6px' }}>{t('m.photo.caption')}</p>
          <input
            type="text"
            placeholder={t('m.photo.captionPlaceholder')}
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
            style={{
              width: '100%',
              padding: '12px 14px',
              borderRadius: 'var(--radius-md)',
              border: '1px solid var(--separator)',
              background: 'var(--system-bg)',
              color: 'var(--label-primary)',
              fontSize: '15px',
              marginBottom: '20px',
              fontFamily: 'inherit'
            }}
          />

          <button
            className="btn btn-primary"
            style={{ width: '100%' }}
            onClick={submitShot}
            disabled={submitting || !photo}
          >
            {submitting ? 'Posting...' : 'Post'}
          </button>
          {postError && <p role="alert" style={{ fontSize: '13px', color: 'var(--error)', marginTop: '8px' }}>{postError}</p>}
        </div>
      </div>
    </main>
  )
}
