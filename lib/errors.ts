// lib/errors.ts — the one way user-facing errors become text.
// API routes answer { error, code } in English (patois where it fits).
// English users see that message as-is; Spanish, German and French users get
// it translated (lib/i18n-errors.ts), or failing that a plain message picked
// by the error code or HTTP status.
import { t, type DictKey, type Lang } from '@/lib/i18n'
import { translateApiError } from '@/lib/i18n-errors'

export class ApiError extends Error {
  status: number
  code?: string
  constructor(message: string, status: number, code?: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

const BY_CODE: Record<string, DictKey> = {
  SESSION_EXPIRED: 'm.err.session',
  LOGIN_REQUIRED: 'm.err.login',
  EMAIL_UNVERIFIED: 'm.err.verify',
  RATE_LIMITED: 'm.err.rateLimited',
  INVALID_BODY: 'm.err.invalid',
  FORBIDDEN: 'm.err.forbidden',
  TRIP_FORBIDDEN: 'm.err.tripForbidden',
  SLOT_UNAVAILABLE: 'm.err.slot',
  TOKEN_EXPIRED: 'm.err.linkExpired',
  NETWORK: 'm.err.network',
  QR_INVALID: 'm.scan.invalid',
  TOO_FAR: 'm.scan.tooFar',
  ALREADY_TODAY: 'm.scan.already',
  GPS_FUZZY: 'm.scan.fuzzy',
  USE_QR: 'm.scan.useQr',
  VISIT_REQUIRED: 'm.rewards.visitRequired',
  PARTNER_NOT_FOUND: 'm.partner.notFound',
  NO_TRIP: 'm.recap.noTrip',
  COMING_SOON: 'm.soon'
}

const BY_STATUS: Record<number, DictKey> = {
  400: 'm.err.invalid',
  401: 'm.err.login',
  402: 'm.err.wallet',
  403: 'm.err.forbidden',
  404: 'm.err.notFound',
  409: 'm.err.conflict',
  410: 'm.err.linkExpired',
  429: 'm.err.rateLimited'
}

/** Turns anything thrown (ApiError, Error, network failure) into the message to show. */
export function errorText(error: unknown, lang: Lang): string {
  const isNetwork = error instanceof TypeError || (error instanceof Error && /fetch|network/i.test(error.message) && !(error instanceof ApiError))
  if (isNetwork) return t(lang, 'm.err.network')
  if (lang === 'en' && error instanceof Error && error.message) return error.message
  // The API's own message, translated (lib/i18n-errors.ts).
  if (lang !== 'en' && error instanceof Error && error.message) {
    const translated = translateApiError(error.message, lang)
    if (translated) return translated
  }
  if (error instanceof ApiError) {
    const key = (error.code && BY_CODE[error.code]) || BY_STATUS[error.status]
    if (key) return t(lang, key)
  }
  return t(lang, 'm.err.generic')
}

/** Reads a failed fetch Response into an ApiError. */
export async function responseError(res: Response): Promise<ApiError> {
  const data = await res.json().catch(() => ({}))
  return new ApiError(typeof data?.error === 'string' ? data.error : '', res.status, typeof data?.code === 'string' ? data.code : undefined)
}
