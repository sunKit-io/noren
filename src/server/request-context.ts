import { cache } from 'react'
import { cookies, headers } from 'next/headers'
import type { ResellerLocale } from '@misebako/sdk/schemas'
import { resolveRequestLocale } from '@/i18n/locale'
import {
  CURRENCY_COOKIE_NAME,
  HTTP_QUOTE_SESSION_COOKIE_NAME,
  HTTPS_QUOTE_SESSION_COOKIE_NAME,
  LOCALE_COOKIE_NAME,
  normalizeReferralCode,
  REFERRAL_COOKIE_NAME,
} from '@/shared/cookie-names'

export interface ServerPreferences {
  locale: ResellerLocale
  currency: string | null
  initialReferralCode: string | null
  quoteSessionToken: string | null
}

function normalizeCurrency(raw?: string | null): string | null {
  if (!raw) return null
  const upper = raw.trim().toUpperCase()
  return /^[A-Z]{3}$/.test(upper) ? upper : null
}

const readCookiesAndHeaders = cache(() => Promise.all([cookies(), headers()]))

/** Read SSR locale, display currency, referral, and quote session cookies once per request. */
export const getServerPreferences = cache(async (queryLocale?: string | null): Promise<ServerPreferences> => {
  const [cookieStore, headerList] = await readCookiesAndHeaders()
  const locale = resolveRequestLocale({
    queryLocale,
    cookieLocale: cookieStore.get(LOCALE_COOKIE_NAME)?.value,
    acceptLanguage: headerList.get('accept-language'),
  })
  const qsRaw =
    cookieStore.get(HTTPS_QUOTE_SESSION_COOKIE_NAME)?.value
    ?? cookieStore.get(HTTP_QUOTE_SESSION_COOKIE_NAME)?.value
    ?? null
  const quoteSessionToken = qsRaw && qsRaw.length >= 16 && qsRaw.length <= 256 ? qsRaw : null

  return {
    locale,
    currency: normalizeCurrency(cookieStore.get(CURRENCY_COOKIE_NAME)?.value),
    initialReferralCode: normalizeReferralCode(cookieStore.get(REFERRAL_COOKIE_NAME)?.value),
    quoteSessionToken,
  }
})

/** Resolve the preferred UI/catalog locale from cookies and Accept-Language. */
export async function getServerLocale(queryLocale?: string | null): Promise<ResellerLocale> {
  return (await getServerPreferences(queryLocale)).locale
}
