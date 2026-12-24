// components/account/useAccount.ts — the account screen's state and actions
// (profile, photo, notifications, language and currency, theme, WhatsApp,
// safety contact, invites, data and closing the account). The phone Profile
// tab and the web Account page both use it, with the same section components
// (components/account/sections.tsx).
'use client'

import { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { getAuthToken, getCurrentUser, logout, setCurrentUser, type CurrentUser } from '@/lib/auth-client'
import { useErrorText, useLang } from '@/lib/i18n-client'
import { useLabels } from '@/lib/labels'
import { useLowData } from '@/lib/low-data'
import { authHeaders as authHeadersFor } from '@/lib/api-client'
import { alertsEnabled, disableAlerts, enableAlerts, refreshAlertLocation, syncAlerts } from '@/lib/alerts-client'
import { apiJson, authHeaders, uploadPhoto } from '@/lib/api-client'
import { syncCurrencyFromAccount, useCurrency } from '@/lib/currency'
import { absoluteUrl } from '@/lib/site-url'
import { useRegion } from '@/components/RegionProvider'
import { readTheme, setTheme, type ThemeMode } from '@/lib/theme'
import { useTabShow } from '@/components/TabKeeper'

export const NOTIFY_TYPES = ['bookings', 'events', 'deals', 'live', 'crew', 'trips'] as const
export type NotifyType = (typeof NOTIFY_TYPES)[number]
export const NOTIFY_FIELD = { bookings: 'notifyBookings', events: 'notifyEvents', deals: 'notifyDeals', live: 'notifyLive', crew: 'notifyCrew', trips: 'notifyTrips' } as const

export function useAccount() {
  const router = useRouter()
  const [mounted, setMounted] = useState(false)
  const [user, setUser] = useState<CurrentUser | null>(null)
  const [theme, setThemeMode] = useState<ThemeMode>('system')
  const { town } = useRegion()
  const [notifications, setNotifications] = useState(false)
  const [alertPrefs, setAlertPrefs] = useState({ liveAlerts: true, dealAlerts: true })
  const [alertsBusy, setAlertsBusy] = useState(false)
  const [alertsError, setAlertsError] = useState<string | null>(null)
  const [photoBusy, setPhotoBusy] = useState(false)
  const [photoError, setPhotoError] = useState<string | null>(null)
  const [editOpen, setEditOpen] = useState(false)
  const [form, setForm] = useState({ name: '', bio: '', homeCountry: '', instagramHandle: '' })
  const [whatsapp, setWhatsapp] = useState({ number: '', on: false })
  const [whatsappMsg, setWhatsappMsg] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const { currency, setCurrency } = useCurrency()
  const [showSettingsSheet, setShowSettingsSheet] = useState(false)
  const { lang, setLang, t } = useLang()
  const errorText = useErrorText()
  const labels = useLabels()
  const { lowData, setLowData } = useLowData()
  const [emergency, setEmergency] = useState({ name: '', phone: '' })
  const [emergencyMsg, setEmergencyMsg] = useState<string | null>(null)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleteText, setDeleteText] = useState('')
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const [rate, setRate] = useState<number | null>(null)
  const [referral, setReferral] = useState<{ code: string; link: string; shareText: string; friendBonus: number; inviterBonus: number; pointsPerReferral: number; invited: number; rewarded: number; pointsEarned: number; invitesLeftThisYear: number; friends: { id: string; name: string; progress: string }[] } | null>(null)
  const [crewCode, setCrewCode] = useState('')
  const [crewCodeMsg, setCrewCodeMsg] = useState<string | null>(null)
  const [inviteCopied, setInviteCopied] = useState(false)

  useEffect(() => {
    const current = getCurrentUser()
    setUser(current)
    // Points change server-side (completed trips, referral payouts), so
    // refresh the cached user instead of trusting the copy from login.
    const token = getAuthToken()
    if (token) {
      apiJson<{ user: CurrentUser }>('/api/users/me')
        .then(data => {
          if (data?.user) {
            setCurrentUser(data.user)
            setUser(data.user)
            syncCurrencyFromAccount((data.user as { currency?: string }).currency)
            setEmergency({ name: data.user.emergencyContactName ?? '', phone: data.user.emergencyContactPhone ?? '' })
            setWhatsapp({ number: data.user.whatsappNumber ?? '', on: Boolean(data.user.notifyWhatsapp) })
          }
        })
        .catch(() => {})
      fetch('/api/exchange-rate').then(r => (r.ok ? r.json() : null)).then(d => d?.rate && setRate(d.rate)).catch(() => {})
    }
    if (current) {
      fetch('/api/referrals', { headers: authHeaders() })
        .then(r => (r.ok ? r.json() : null))
        .then(data => { if (data?.code) setReferral(data) })
        .catch(() => {})
    }

    // Light is the default; dark or Auto (dark after sunset) when chosen.
    setThemeMode(readTheme())

    // Alerts are real push subscriptions now, so the toggle reflects the
    // browser's actual state rather than a stored flag.
    alertsEnabled().then(on => {
      setNotifications(on)
      if (on) refreshAlertLocation()
    })
    try {
      const prefs = JSON.parse(localStorage.getItem('alertPrefs') || 'null')
      if (prefs && typeof prefs === 'object') setAlertPrefs({ liveAlerts: prefs.liveAlerts !== false, dealAlerts: prefs.dealAlerts !== false })
    } catch {}

    // Deep link from the inbox: /profile?settings=1
    const params = new URLSearchParams(window.location.search)
    if (params.get('settings') === '1') setShowSettingsSheet(true)
    else if (params.get('edit') === '1' && current) {
      setForm({ name: current.name, bio: current.bio ?? '', homeCountry: current.homeCountry ?? '', instagramHandle: current.instagramHandle ? '@' + current.instagramHandle : '' })
      setEditOpen(true)
    }

    setMounted(true)
  }, [])

  const chooseTheme = (mode: ThemeMode) => {
    setThemeMode(mode)
    setTheme(mode, town)
  }

  // Back on the tab: points and settings may have changed elsewhere.
  useTabShow('/profile', () => {
    if (!getAuthToken()) { setUser(getCurrentUser()); return }
    apiJson<{ user: CurrentUser }>('/api/users/me').then(d => { if (d?.user) { setCurrentUser(d.user); setUser(d.user) } }).catch(() => {})
  })

  const toggleNotifications = async () => {
    setAlertsBusy(true)
    setAlertsError(null)
    try {
      if (notifications) {
        await disableAlerts()
        setNotifications(false)
      } else {
        await enableAlerts(alertPrefs)
        setNotifications(true)
      }
    } catch (e) {
      setAlertsError(errorText(e))
    } finally {
      setAlertsBusy(false)
    }
  }

  const toggleAlertPref = (key: 'liveAlerts' | 'dealAlerts') => {
    const next = { ...alertPrefs, [key]: !alertPrefs[key] }
    setAlertPrefs(next)
    localStorage.setItem('alertPrefs', JSON.stringify(next))
    syncAlerts(next)
  }

  // Profile photo goes to Cloudinary and is saved on the account (avatarUrl).
  const handleProfilePicUpload = () => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = 'image/*'
    input.onchange = async (e) => {
      const file = (e.target as HTMLInputElement).files?.[0]
      if (!file) return
      setPhotoBusy(true)
      setPhotoError(null)
      try {
        const avatarUrl = await uploadPhoto(file, 'avatars')
        const { user: updated } = await apiJson<{ user: CurrentUser }>('/api/users/me', { method: 'PUT', body: { avatarUrl } })
        setCurrentUser(updated)
        setUser(updated)
      } catch (err) {
        setPhotoError(errorText(err))
      } finally {
        setPhotoBusy(false)
      }
    }
    input.click()
  }

  const openEdit = () => {
    if (!user) return
    setForm({ name: user.name, bio: user.bio ?? '', homeCountry: user.homeCountry ?? '', instagramHandle: user.instagramHandle ? '@' + user.instagramHandle : '' })
    setSaveError(null)
    setEditOpen(true)
  }

  const saveProfile = async () => {
    setSaving(true)
    setSaveError(null)
    try {
      const { user: updated } = await apiJson<{ user: CurrentUser }>('/api/users/me', { method: 'PUT', body: { ...form, instagramHandle: form.instagramHandle.trim() || null } })
      setCurrentUser(updated)
      setUser(updated)
      setEditOpen(false)
    } catch (err) {
      setSaveError(errorText(err))
    } finally {
      setSaving(false)
    }
  }

  const shareInvite = async () => {
    if (!referral) return
    // Spec 2: the message leads with the friend's benefit.
    const url = referral.link || absoluteUrl(`/r/${encodeURIComponent(referral.code)}`)
    const text = referral.shareText ? referral.shareText.replace(` ${url}`, '') : t('m.invite.shareText', { code: referral.code, points: referral.pointsPerReferral })
    if (navigator.share) {
      navigator.share({ title: 'ETA', text, url }).catch(() => {})
      return
    }
    await navigator.clipboard?.writeText(`${text} ${url}`).catch(() => {})
    setInviteCopied(true)
    setTimeout(() => setInviteCopied(false), 1800)
  }

  // Forgot the link? A code can be added within 7 days of signing up, before any spending (Spec 2).
  const addCrewCode = async () => {
    if (!crewCode.trim()) return
    const res = await fetch('/api/referrals', { method: 'POST', headers: { 'Content-Type': 'application/json', ...authHeaders() }, body: JSON.stringify({ code: crewCode.trim() }) }).catch(() => null)
    const data = await res?.json().catch(() => ({}))
    setCrewCodeMsg(res?.ok ? (data?.status === 'REJECTED' ? 'This invite doesn’t qualify' : 'Code added. Spend $10 to unlock your bonus points.') : data?.error ?? 'Something went wrong — try again')
    if (res?.ok) setCrewCode('')
  }

  // Per-type notification preferences live on the account; the device's own
  // live/deal flags follow the matching ones so pushes respect them too.
  const toggleNotify = async (type: NotifyType) => {
    if (!user) return
    const field = NOTIFY_FIELD[type]
    const next = !(user[field] ?? true)
    setUser({ ...user, [field]: next })
    try {
      const { user: updated } = await apiJson<{ user: CurrentUser }>('/api/users/me', { method: 'PUT', body: { [field]: next } })
      setCurrentUser(updated)
      setUser(updated)
      if (type === 'live' || type === 'deals') {
        const prefs = { liveAlerts: updated.notifyLive !== false, dealAlerts: updated.notifyDeals !== false }
        setAlertPrefs(prefs)
        localStorage.setItem('alertPrefs', JSON.stringify(prefs))
        syncAlerts(prefs)
      }
    } catch (e) {
      setUser(user)
      setAlertsError(errorText(e))
    }
  }

  const saveEmergency = async () => {
    setEmergencyMsg(null)
    try {
      const { user: updated } = await apiJson<{ user: CurrentUser }>('/api/users/me', { method: 'PUT', body: { emergencyContactName: emergency.name, emergencyContactPhone: emergency.phone } })
      setCurrentUser(updated)
      setUser(updated)
      setEmergencyMsg(t('m.profile.saved2'))
    } catch (e) {
      setEmergencyMsg(errorText(e))
    }
  }

  const saveWhatsapp = async (next: { number: string; on: boolean }) => {
    setWhatsappMsg(null)
    try {
      const { user: updated } = await apiJson<{ user: CurrentUser }>('/api/users/me', { method: 'PUT', body: { whatsappNumber: next.number.trim() || null, notifyWhatsapp: next.on && Boolean(next.number.trim()) } })
      setCurrentUser(updated)
      setUser(updated)
      setWhatsapp({ number: updated.whatsappNumber ?? '', on: Boolean(updated.notifyWhatsapp) })
      setWhatsappMsg(t('m.profile.saved2'))
    } catch (e) {
      setWhatsappMsg(errorText(e))
    }
  }

  const openSettings = () => setShowSettingsSheet(true)

  const downloadData = async () => {
    try {
      const res = await fetch('/api/users/me/export', { headers: authHeadersFor() })
      if (!res.ok) throw new Error()
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `eta-my-data-${new Date().toISOString().slice(0, 10)}.json`
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (e) {
      setAlertsError(errorText(e))
    }
  }

  const deleteAccount = async () => {
    setDeleting(true)
    setDeleteError(null)
    try {
      await apiJson('/api/users/me', { method: 'DELETE', body: { confirm: 'DELETE' } })
      await logout()
      router.push('/login')
    } catch (e) {
      setDeleteError(errorText(e))
      setDeleting(false)
    }
  }

  const [loggingOut, setLoggingOut] = useState(false)
  const handleLogout = async () => {
    setLoggingOut(true)
    await logout()
    router.push('/login')
  }

  const menuItems: { label: string; icon: string; href?: string; onClick?: () => void }[] = [
    { label: t('m.profile.bookings'), icon: 'clock', href: '/bookings' },
    { label: t('m.trips.title'), icon: 'plane', href: '/trips' },
    { label: t('m.profile.notifications'), icon: 'bell', href: '/notifications' },
    { label: t('m.profile.saved'), icon: 'heart', href: '/saved' },
    { label: t('m.profile.rewards'), icon: 'gift', href: '/rewards' },
    { label: 'Sign-in and security', icon: 'lock', href: '/account/security' },
    { label: 'Privacy', icon: 'shield', href: '/account/privacy' },
    // The business side is its own app (Spec 7); this only opens it.
    ...(user && (user.role === 'VENDOR' || user.role === 'ADMIN') ? [{ label: 'ETA Business', icon: 'marketplace', href: '/biz' }] : [{ label: 'Add your business', icon: 'marketplace', href: '/web/for-vendors' }]),
    { label: t('m.profile.settings'), icon: 'settings', onClick: openSettings }
  ]

  return { mounted, user, setUser, theme, town, notifications, alertPrefs, alertsBusy, alertsError, photoBusy, photoError, editOpen, setEditOpen, form, setForm, whatsapp, setWhatsapp, whatsappMsg, saving, saveError, currency, setCurrency, showSettingsSheet, setShowSettingsSheet, lang, setLang, t, labels, lowData, setLowData, emergency, setEmergency, emergencyMsg, deleteOpen, setDeleteOpen, deleteText, setDeleteText, deleting, deleteError, setDeleteError, rate, referral, crewCode, setCrewCode, crewCodeMsg, inviteCopied, chooseTheme, toggleNotifications, toggleAlertPref, handleProfilePicUpload, openEdit, saveProfile, shareInvite, addCrewCode, toggleNotify, saveEmergency, saveWhatsapp, openSettings, downloadData, deleteAccount, loggingOut, handleLogout, menuItems }
}

export type Account = ReturnType<typeof useAccount>
