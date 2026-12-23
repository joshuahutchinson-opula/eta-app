// lib/email.ts — every email ETA sends goes through send() here.
//
// Provider: Resend or Postmark, picked by EMAIL_PROVIDER ("resend" |
// "postmark"); when that's unset, a key starting "re_" means Resend and
// anything else Postmark.
//   EMAIL_API_KEY  the provider's API key (Postmark: the server token)
//   EMAIL_FROM     the verified sender, e.g. "ETA <hello@eta.example.com>"
// With no key configured the email is written to the server log instead,
// so flows still work in development.
import { absoluteUrl } from '@/lib/site-url'

export interface EmailMessage {
  to: string
  subject: string
  html: string
  text: string
  /** Files sent with the email (base64 content), e.g. the monthly statement's PDF and spreadsheet. */
  attachments?: Array<{ filename: string; content: string; contentType: string }>
}

export function emailConfigured(): boolean {
  return Boolean(process.env.EMAIL_API_KEY && process.env.EMAIL_FROM)
}

function provider(): 'resend' | 'postmark' {
  const p = process.env.EMAIL_PROVIDER?.toLowerCase()
  if (p === 'resend' || p === 'postmark') return p
  return process.env.EMAIL_API_KEY?.startsWith('re_') ? 'resend' : 'postmark'
}

/** Tests read sent emails here instead of sending them. */
export const testOutbox: EmailMessage[] = []

/** Sends one email. Never throws — a failed email must not fail the request that triggered it. */
export async function send(msg: EmailMessage): Promise<boolean> {
  if (process.env.NODE_ENV === 'test') {
    testOutbox.push(msg)
    return true
  }
  if (!emailConfigured()) {
    console.log(`[email not configured] to=${msg.to} subject="${msg.subject}"\n${msg.text}`)
    return false
  }
  const key = process.env.EMAIL_API_KEY!
  const from = process.env.EMAIL_FROM!
  try {
    const res = provider() === 'resend'
      ? await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ from, to: [msg.to], subject: msg.subject, html: msg.html, text: msg.text, ...(msg.attachments?.length ? { attachments: msg.attachments.map(a => ({ filename: a.filename, content: a.content })) } : {}) })
        })
      : await fetch('https://api.postmarkapp.com/email', {
          method: 'POST',
          headers: { 'X-Postmark-Server-Token': key, 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ From: from, To: msg.to, Subject: msg.subject, HtmlBody: msg.html, TextBody: msg.text, MessageStream: 'outbound', ...(msg.attachments?.length ? { Attachments: msg.attachments.map(a => ({ Name: a.filename, Content: a.content, ContentType: a.contentType })) } : {}) })
        })
    if (!res.ok) console.error('Email send failed:', res.status, await res.text().catch(() => ''))
    return res.ok
  } catch (error) {
    console.error('Email send failed:', error)
    return false
  }
}

// ---------- Templates ----------

const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!))

/** One branded layout: ETA wordmark, a heading, a few lines, an optional button. */
function layout(opts: { heading: string; lines: string[]; button?: { label: string; url: string }; rows?: Array<[string, string]>; footer?: string }): { html: string; text: string } {
  const rows = opts.rows?.length
    ? `<table role="presentation" width="100%" style="border-collapse:collapse;margin:16px 0">${opts.rows.map(([k, v]) => `<tr><td style="padding:6px 0;color:#6b6b70;font-size:14px">${esc(k)}</td><td style="padding:6px 0;text-align:right;font-weight:600;font-size:14px">${esc(v)}</td></tr>`).join('')}</table>`
    : ''
  const button = opts.button
    ? `<p style="margin:24px 0"><a href="${esc(opts.button.url)}" style="display:inline-block;background:#B82010;color:#ffffff;text-decoration:none;font-weight:700;padding:12px 22px;border-radius:12px">${esc(opts.button.label)}</a></p><p style="font-size:12px;color:#8e8e93;word-break:break-all">${esc(opts.button.url)}</p>`
    : ''
  const html = `<!doctype html><html><body style="margin:0;background:#F2F2F7;font-family:-apple-system,Segoe UI,Inter,Arial,sans-serif;color:#000">
<table role="presentation" width="100%" style="padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" style="max-width:520px;background:#ffffff;border-radius:20px;padding:28px">
<tr><td>
<p style="margin:0 0 20px;font-size:22px;font-weight:800;letter-spacing:2px;color:#B82010">ETA</p>
<h1 style="margin:0 0 12px;font-size:22px">${esc(opts.heading)}</h1>
${opts.lines.map(l => `<p style="margin:0 0 10px;font-size:15px;line-height:1.5">${esc(l)}</p>`).join('')}
${rows}${button}
<p style="margin:24px 0 0;font-size:12px;color:#8e8e93">${esc(opts.footer ?? 'ETA — Experience, Travel, Adventure. See the Real Jamaica.')}</p>
</td></tr></table></td></tr></table></body></html>`
  const text = [opts.heading, '', ...opts.lines, ...(opts.rows ?? []).map(([k, v]) => `${k}: ${v}`), ...(opts.button ? ['', `${opts.button.label}: ${opts.button.url}`] : [])].join('\n')
  return { html, text }
}

export function verificationEmail(to: string, name: string, token: string): EmailMessage {
  const url = absoluteUrl(`/verify-email?token=${encodeURIComponent(token)}`)
  return {
    to,
    subject: 'Confirm your email for ETA',
    ...layout({
      heading: `Wah Gwan, ${name.split(' ')[0]}!`,
      lines: ['Tap the button to confirm your email. You can look around ETA right away; booking, reviewing and posting unlock once you confirm.', 'The link works for 48 hours.'],
      button: { label: 'Confirm my email', url },
      footer: 'Didn’t sign up for ETA? You can ignore this email.'
    })
  }
}

export function passwordResetEmail(to: string, token: string): EmailMessage {
  const url = absoluteUrl(`/reset-password?token=${encodeURIComponent(token)}`)
  return {
    to,
    subject: 'Reset your ETA password',
    ...layout({
      heading: 'Set a new password',
      lines: ['Someone (hopefully you) asked to reset the password on your ETA account.', 'The link works for one hour and only once.'],
      button: { label: 'Choose a new password', url },
      footer: 'Didn’t ask for this? Ignore this email — your password stays the same.'
    })
  }
}

export interface BookingEmailInfo {
  title: string
  when: string
  partySize: number
  total: string
  code: string
  meetingPoint?: string | null
  bookingUrl: string
}

export function bookingConfirmationEmail(to: string, b: BookingEmailInfo): EmailMessage {
  return {
    to,
    subject: `Booked: ${b.title}`,
    ...layout({
      heading: 'Book off! You’re all set.',
      lines: [`${b.title} is confirmed. Show your ticket code when you arrive.`],
      rows: [['When', b.when], ['Party', String(b.partySize)], ['Total', b.total], ['Ticket', b.code], ...(b.meetingPoint ? [['Meeting point', b.meetingPoint] as [string, string]] : [])],
      button: { label: 'Open My Bookings', url: b.bookingUrl }
    })
  }
}

export function bookingReminderEmail(to: string, b: BookingEmailInfo, lead: 'day' | 'hour'): EmailMessage {
  return {
    to,
    subject: lead === 'day' ? `Tomorrow: ${b.title}` : `In one hour: ${b.title}`,
    ...layout({
      heading: lead === 'day' ? 'See you tomorrow' : 'Starting in an hour',
      lines: [`${b.title} — ${b.when}.`, ...(b.meetingPoint ? [`Meet at ${b.meetingPoint}.`] : [])],
      rows: [['Ticket', b.code], ['Party', String(b.partySize)]],
      button: { label: 'Open my ticket', url: b.bookingUrl }
    })
  }
}

export function receiptEmail(to: string, r: { description: string; amount: string; date: string; rail: string; ref: string; receiptUrl: string }): EmailMessage {
  return {
    to,
    subject: `Your ETA receipt — ${r.description}`,
    ...layout({
      heading: 'Receipt',
      lines: [r.description],
      rows: [['Amount', r.amount], ['Date', r.date], ['Paid with', r.rail], ['Receipt ref', r.ref]],
      button: { label: 'View receipt', url: r.receiptUrl }
    })
  }
}

/** To a vendor's owner: a new booking or reservation request came in (lib/vendor-bookings.ts). */
export function vendorNewBookingEmail(to: string, b: { vendorName: string; kind: 'booking' | 'reservation'; title: string; when: string; partySize: number; guest: string; total: string | null; note: string | null; priority: boolean }): EmailMessage {
  const heading = b.kind === 'reservation' ? 'New reservation request' : 'New booking'
  return {
    to,
    subject: `${heading} · ${b.vendorName}`,
    ...layout({
      heading,
      lines: [
        b.kind === 'reservation' ? `${b.guest} would like a table at ${b.vendorName}. Accept or decline it in the ETA vendor app.` : `${b.guest} booked ${b.title}. Confirm it in the ETA vendor app.`,
        ...(b.priority ? ['Priority guest (Insider or higher).'] : [])
      ],
      rows: [['When', b.when], ['Party', String(b.partySize)], ['Guest', b.guest], ...(b.total ? [['Total', b.total] as [string, string]] : []), ...(b.note ? [['Note', b.note] as [string, string]] : [])],
      footer: 'You’re getting this because you run this business on ETA.'
    })
  }
}

/** To a new vendor owner: set a password and sign in to run their business on ETA. */
export function vendorInviteEmail(to: string, name: string, vendorName: string, token: string): EmailMessage {
  const url = absoluteUrl(`/reset-password?token=${encodeURIComponent(token)}`)
  return {
    to,
    subject: `You’re invited to run ${vendorName} on ETA`,
    ...layout({
      heading: `Wah Gwan, ${name.split(' ')[0]}!`,
      lines: [`ETA has set up ${vendorName}. Choose a password to sign in to the ETA vendor app, where you’ll see bookings, reservations and your QR card.`, 'The link works for 7 days.'],
      button: { label: 'Set my password', url },
      footer: 'Not expecting this? You can ignore this email.'
    })
  }
}


// ---------- Accounts (Spec 6) ----------

export function signInCodeEmail(to: string, code: string, minutes: number): EmailMessage {
  const { html, text } = layout({ heading: `${code} is your ETA code`, lines: [`Enter this code in ETA to continue. It works once, for ${minutes} minutes.`, 'If you didn’t ask for it, you can ignore this email.'] })
  return { to, subject: `${code} is your ETA code`, html, text }
}

export function newSignInEmail(to: string, device: string, when: string, notMeUrl: string): EmailMessage {
  const { html, text } = layout({
    heading: 'New sign-in to your ETA account',
    lines: [`Someone signed in on ${device}, ${when}.`, 'If this was you, there’s nothing to do.'],
    button: { label: 'This wasn’t me', url: notMeUrl },
  })
  return { to, subject: `New sign-in on ${device}`, html, text }
}

export function signedOutOldestEmail(to: string, device: string): EmailMessage {
  const { html, text } = layout({ heading: 'We signed out an old phone', lines: [`You’re signed in on more phones than ETA allows, so we signed out the one used longest ago (${device}).`] })
  return { to, subject: 'We signed out an old phone', html, text }
}

export function contactChangedEmail(to: string, what: 'email' | 'phone', masked: string): EmailMessage {
  const { html, text } = layout({ heading: `Your ETA ${what} was changed`, lines: [`Your account’s ${what} is now ${masked}.`, 'If you didn’t do this, reply to this email or open ETA → Settings → Sign-in and security.'] })
  return { to, subject: `Your ETA ${what} was changed`, html, text }
}

export function dataExportEmail(to: string, url: string): EmailMessage {
  const { html, text } = layout({ heading: 'Your ETA data is ready', lines: ['Here’s a copy of everything ETA holds about your account: trips, bookings, tickets, payments and points.', 'The link works for 30 days while you’re signed in.'], button: { label: 'Download my data', url } })
  return { to, subject: 'Your ETA data is ready', html, text }
}

export function accountClosedEmail(to: string, wipeDate: string): EmailMessage {
  const { html, text } = layout({ heading: 'Your ETA account is closed', lines: [`Your wallet has been refunded and your bookings cancelled. Your details will be wiped on ${wipeDate}.`, 'Changed your mind? Sign in before then to reopen your account with its points and trips.'] })
  return { to, subject: 'Your ETA account is closed', html, text }
}

// ---------- Business App (Spec 7) ----------

export function bankChangedEmail(to: string, business: string, last4: string, holdUntil: string): EmailMessage {
  const { html, text } = layout({
    heading: `${business}: bank details changed`,
    lines: [`Payouts for ${business} now go to the account ending ${last4}.`, `To keep your money safe, the next payout waits until ${holdUntil}.`, 'If you didn’t make this change, reply to this email now.'],
  })
  return { to, subject: `${business}: bank details changed`, html, text }
}

export function businessStateEmail(to: string, business: string, heading: string, lines: string[]): EmailMessage {
  const { html, text } = layout({ heading: `${business}: ${heading}`, lines })
  return { to, subject: `${business}: ${heading}`, html, text }
}

export function staffAddedEmail(to: string, business: string, role: string, url: string): EmailMessage {
  const { html, text } = layout({ heading: `You’re on the team at ${business}`, lines: [`You were added as ${role.toLowerCase()}. Open the ETA Business app with your ETA account to start.`], button: { label: 'Open ETA Business', url } })
  return { to, subject: `You’re on the team at ${business}`, html, text }
}

/** The monthly statement (Spec 7), with its PDF and spreadsheet attached. */
export function statementEmail(to: string, vendorName: string, monthLabel: string, rows: Array<[string, string]>, url: string, files: EmailMessage['attachments']): EmailMessage {
  const { html, text } = layout({
    heading: `Your ${monthLabel} statement`,
    lines: [`Sales, ETA fees, refunds and payouts for ${vendorName}. The PDF and spreadsheet are attached; ETA's fee is its own line for your tax return.`],
    rows,
    button: { label: 'Open in the business app', url },
  })
  return { to, subject: `${vendorName}: ${monthLabel} statement`, html, text, attachments: files }
}
