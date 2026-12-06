export const HTTPS_BUYER_COOKIE_NAME = '__Host-noren_buyer'
export const HTTP_BUYER_COOKIE_NAME = 'noren_buyer'
export const HTTPS_QUOTE_SESSION_COOKIE_NAME = '__Host-noren_qs'
export const HTTP_QUOTE_SESSION_COOKIE_NAME = 'noren_qs'

export const REFERRAL_COOKIE_NAME = 'noren_ref'
export const LOCALE_COOKIE_NAME = 'noren_locale'
export const CURRENCY_COOKIE_NAME = 'noren_currency'

export const REFERRAL_CODE_REGEX = /^[A-Za-z0-9_-]{4,32}$/

export function normalizeReferralCode(raw?: string | null): string | null {
  if (!raw) return null
  const trimmed = raw.trim().toUpperCase()
  return REFERRAL_CODE_REGEX.test(trimmed) ? trimmed : null
}

export function isHttpsRequest(request: Request): boolean {
  try {
    const url = new URL(request.url)
    if (url.protocol === 'https:') return true
  } catch {
    // Fallback to forwarded header check
  }
  const proto = request.headers.get('x-forwarded-proto')
  return proto?.split(',')[0]?.trim().toLowerCase() === 'https'
}
