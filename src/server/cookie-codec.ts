import {
  HTTP_BUYER_COOKIE_NAME,
  HTTP_QUOTE_SESSION_COOKIE_NAME,
  HTTPS_BUYER_COOKIE_NAME,
  HTTPS_QUOTE_SESSION_COOKIE_NAME,
  isHttpsRequest,
  normalizeReferralCode,
  REFERRAL_COOKIE_NAME,
} from '../shared/cookie-names.ts'

export interface CookieSpec {
  readonly httpName: string
  readonly httpsName?: string
  readonly httpOnly: boolean
  readonly sameSite: 'Lax' | 'Strict' | 'None'
  readonly path: string
}

export interface CookieStoreLike {
  get(name: string): { readonly value: string } | undefined
}

const DEFAULT_MAX_AGE_SECONDS = 24 * 3600
const THIRTY_DAYS_SECONDS = 30 * 86_400

/** Parse an HTTP `Cookie` header into a decoded key-value map. */
export function parseCookieHeader(header: string | null): Map<string, string> {
  const map = new Map<string, string>()
  if (!header) return map
  for (const part of header.split(';')) {
    const idx = part.indexOf('=')
    if (idx <= 0) continue
    const key = part.slice(0, idx).trim()
    const value = part.slice(idx + 1).trim()
    if (key) {
      try {
        map.set(key, decodeURIComponent(value))
      } catch {
        map.set(key, value)
      }
    }
  }
  return map
}

/** Policy base class for storefront session and tracking cookies. */
export abstract class AbstractCookieCodec<T> {
  abstract readonly spec: CookieSpec

  static parseCookieHeader(header: string | null): Map<string, string> {
    return parseCookieHeader(header)
  }

  parseCookieHeader(header: string | null): Map<string, string> {
    return parseCookieHeader(header)
  }

  resolveCookieName(isHttps: boolean): string {
    return isHttps && this.spec.httpsName ? this.spec.httpsName : this.spec.httpName
  }

  formatSetCookieHeader(name: string, value: string, maxAgeSeconds: number, isHttps: boolean): string {
    const parts = [
      `${name}=${encodeURIComponent(value)}`,
      `Path=${this.spec.path}`,
    ]
    if (this.spec.httpOnly) {
      parts.push('HttpOnly')
    }
    parts.push(`SameSite=${this.spec.sameSite}`)
    parts.push(`Max-Age=${maxAgeSeconds}`)
    if (isHttps) {
      parts.push('Secure')
    }
    return parts.join('; ')
  }

  formatClearHeaders(isHttps: boolean): string[] {
    if (this.spec.httpsName) {
      const list = [this.formatSetCookieHeader(this.spec.httpName, '', 0, false)]
      if (isHttps) {
        list.push(this.formatSetCookieHeader(this.spec.httpsName, '', 0, true))
      }
      return list
    }
    return [this.formatSetCookieHeader(this.spec.httpName, '', 0, isHttps)]
  }

  readFromHeader(cookieHeader: string | null): T | null {
    return this.readFromMap(this.parseCookieHeader(cookieHeader))
  }

  readFromRequest(request: Request): T | null {
    return this.readFromHeader(request.headers.get('cookie'))
  }

  readFromStore(store: CookieStoreLike): T | null {
    const map = new Map<string, string>()
    if (this.spec.httpsName) {
      const httpsVal = store.get(this.spec.httpsName)?.value
      if (httpsVal !== undefined) map.set(this.spec.httpsName, httpsVal)
    }
    const httpVal = store.get(this.spec.httpName)?.value
    if (httpVal !== undefined) map.set(this.spec.httpName, httpVal)
    return this.readFromMap(map)
  }

  abstract readFromMap(map: ReadonlyMap<string, string>): T | null
}

/** Codec for the buyer authentication session cookie (`__Host-noren_buyer` / `noren_buyer`). */
export class BuyerSessionCookieCodec extends AbstractCookieCodec<string> {
  readonly spec: CookieSpec = {
    httpName: HTTP_BUYER_COOKIE_NAME,
    httpsName: HTTPS_BUYER_COOKIE_NAME,
    httpOnly: true,
    sameSite: 'Lax',
    path: '/',
  }

  readFromMap(map: ReadonlyMap<string, string>): string | null {
    return map.get(HTTPS_BUYER_COOKIE_NAME) ?? map.get(HTTP_BUYER_COOKIE_NAME) ?? null
  }

  buildSetHeader(token: string, expiresAtIso: string, isHttps: boolean, nowMs: number = Date.now()): string {
    const name = this.resolveCookieName(isHttps)
    const expiresMs = Date.parse(expiresAtIso)
    const maxAge = Number.isFinite(expiresMs)
      ? Math.max(60, Math.floor((expiresMs - nowMs) / 1000))
      : DEFAULT_MAX_AGE_SECONDS
    return this.formatSetCookieHeader(name, token, maxAge, isHttps)
  }
}

/** Codec for the configured-quote session cookie (`__Host-noren_qs` / `noren_qs`). */
export class QuoteSessionCookieCodec extends AbstractCookieCodec<string> {
  readonly spec: CookieSpec = {
    httpName: HTTP_QUOTE_SESSION_COOKIE_NAME,
    httpsName: HTTPS_QUOTE_SESSION_COOKIE_NAME,
    httpOnly: true,
    sameSite: 'Lax',
    path: '/',
  }

  readFromMap(map: ReadonlyMap<string, string>): string | null {
    const raw = map.get(HTTPS_QUOTE_SESSION_COOKIE_NAME) ?? map.get(HTTP_QUOTE_SESSION_COOKIE_NAME) ?? null
    return raw && raw.length >= 16 && raw.length <= 256 ? raw : null
  }

  getOrCreate(request: Request): { token: string; setCookieHeader?: string } {
    const existing = this.readFromRequest(request)
    if (existing) {
      return { token: existing }
    }
    const token = `${crypto.randomUUID()}-${crypto.randomUUID()}`.slice(0, 64)
    const https = isHttpsRequest(request)
    const name = this.resolveCookieName(https)
    return {
      token,
      setCookieHeader: this.formatSetCookieHeader(name, token, THIRTY_DAYS_SECONDS, https),
    }
  }
}

/** Codec for the affiliate referral tracking cookie (`noren_ref`). */
export class ReferralCookieCodec extends AbstractCookieCodec<string> {
  readonly spec: CookieSpec = {
    httpName: REFERRAL_COOKIE_NAME,
    httpOnly: false,
    sameSite: 'Lax',
    path: '/',
  }

  readFromMap(map: ReadonlyMap<string, string>): string | null {
    return normalizeReferralCode(map.get(REFERRAL_COOKIE_NAME))
  }

  buildSetHeader(code: string, isHttps: boolean): string {
    return this.formatSetCookieHeader(this.resolveCookieName(isHttps), code, THIRTY_DAYS_SECONDS, isHttps)
  }
}

export const buyerSessionCookieCodec = new BuyerSessionCookieCodec()
export const quoteSessionCookieCodec = new QuoteSessionCookieCodec()
export const referralCookieCodec = new ReferralCookieCodec()
