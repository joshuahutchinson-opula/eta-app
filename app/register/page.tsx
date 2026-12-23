// app/register/page.tsx — sign-up now happens on the login screen with
// Apple, Google or an email code (Spec 6). Old links (with ?ref=) still work.
'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'

export default function RegisterPage() {
  const router = useRouter()
  useEffect(() => {
    router.replace(`/login${window.location.search}`)
  }, [router])
  return null
}
