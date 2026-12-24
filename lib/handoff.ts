// lib/handoff.ts — "Send to my phone" (redesign: phone-only jobs hand off).
// On a big screen, Scan & Pay, live ticket QRs, check-ins, Explore mode,
// posting stories and "I feel unsafe" show a QR plus this button. It sends
// the same link to the member's own phones: an inbox entry and a push to
// each device, or an email when no phone has alerts on. Only links to ETA's
// own pages are sent, so it can't be used to pass anyone an outside link.
import webpush from 'web-push'
import { prisma } from '@/lib/prisma'
import { pushConfigured } from '@/lib/alerts'
import { send } from '@/lib/email'
import { absoluteUrl } from '@/lib/site-url'

/** Phone-only jobs the web hands off, with the words the notice uses. */
export const HANDOFF_JOBS = {
  pay: 'Scan & Pay',
  ticket: 'Your live ticket',
  checkin: 'Check in',
  explore: 'Explore mode',
  story: 'Post a story',
  safety: 'I feel unsafe',
  door: 'Door mode',
  open: 'Open ETA',
} as const
export type HandoffJob = keyof typeof HANDOFF_JOBS

/** A same-site path ("/tickets/abc"), or null. Absolute, protocol-relative and script links are refused. */
export function safePath(input: string): string | null {
  const p = input.trim()
  if (!p.startsWith('/') || p.startsWith('//') || p.startsWith('/\\')) return null
  if (/[\u0000-\u001f\s]/.test(p) || p.length > 300) return null
  return p
}

export type HandoffResult = { ok: true; via: 'push' | 'email'; devices: number } | { ok: false; reason: 'BAD_LINK' | 'NO_USER' }

export async function sendToPhone(userId: string, job: HandoffJob, path: string): Promise<HandoffResult> {
  const clean = safePath(path)
  if (!clean) return { ok: false, reason: 'BAD_LINK' }
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true, deletedAt: true } })
  if (!user || user.deletedAt) return { ok: false, reason: 'NO_USER' }

  const title = HANDOFF_JOBS[job]
  const body = 'Tap to open it on this phone.'
  // Each send is its own inbox entry (the key carries the time), so pressing it twice sends twice.
  await prisma.notificationLog.create({ data: { userId, key: `handoff:${job}:${Date.now()}`, type: 'handoff', title, body, url: clean } })

  const subs = pushConfigured() ? await prisma.alertSubscription.findMany({ where: { userId } }) : []
  let devices = 0
  await Promise.all(subs.map(async sub => {
    try {
      await webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, JSON.stringify({ tag: `handoff:${job}`, title, body, url: clean }), { TTL: 600 })
      devices++
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode
      if (status === 404 || status === 410) await prisma.alertSubscription.delete({ where: { id: sub.id } }).catch(() => {})
    }
  }))
  if (devices > 0) return { ok: true, via: 'push', devices }

  const url = absoluteUrl(clean)
  await send({
    to: user.email,
    subject: `${title}: open it on your phone`,
    text: `Open this on your phone:\n\n${url}\n\nYou asked ETA to send it from a computer.`,
    html: `<p>Open this on your phone:</p><p><a href="${url}">${title}</a></p><p style="color:#6C6C70">You asked ETA to send it from a computer.</p>`,
  })
  return { ok: true, via: 'email', devices: 0 }
}
