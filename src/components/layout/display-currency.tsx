'use client'

import { useRouter } from 'next/navigation'
import { createContext, useCallback, useContext, useMemo, type ReactNode } from 'react'
import type { ResellerDisplayRate, ResellerLocale } from '@misebako/sdk/schemas'
import {
  DisplayCurrencyProvider,
  useDisplayCurrency,
  useFormattedDisplayPrice,
  useOptionalDisplayCurrency,
  type DisplayCurrencyRate,
  type FormattedDisplayPrice,
} from '@misebako/ui/display-currency'
import { RegionMenu as SharedRegionMenu } from '@misebako/ui/region-menu'
import { localeLabels, supportedLocales } from '@/i18n/locale'
import { CURRENCY_COOKIE_NAME, LOCALE_COOKIE_NAME } from '@/shared/cookie-names'

export { RegionMark } from '@misebako/ui/region-menu'
export type { FormattedDisplayPrice }

const FALLBACK_CURRENCIES = ['USD', 'EUR', 'GBP', 'JPY', 'CNY', 'HKD', 'TWD', 'SGD', 'KRW', 'AUD', 'CAD'] as const

export interface DisplayPricesContextValue {
  locale: ResellerLocale
  currency: string
  baseCurrency: string
  currencies: string[]
  rates: DisplayCurrencyRate[]
  activeRate: DisplayCurrencyRate | null
  missingRate: boolean
  formatAmount: (minor: string | bigint, sourceCurrency?: string) => FormattedDisplayPrice
}

const DisplayLocaleContext = createContext<ResellerLocale>('en-US')

export function DisplayPricesProvider({
  locale,
  baseCurrency,
  initialCurrency,
  currencies,
  rates,
  renderedAt,
  children,
}: {
  locale: ResellerLocale
  baseCurrency: string
  initialCurrency: string | null
  currencies: string[]
  rates: ResellerDisplayRate[]
  renderedAt?: number
  children: ReactNode
}) {
  const router = useRouter()

  const menuCurrencies = useMemo(
    () => Array.from(new Set([baseCurrency, ...currencies, ...FALLBACK_CURRENCIES])),
    [baseCurrency, currencies],
  )

  const normalizedInitial = useMemo(() => {
    if (!initialCurrency) return null
    if (
      initialCurrency === baseCurrency
      || currencies.includes(initialCurrency)
      || rates.some(r => r.currency === initialCurrency)
    ) {
      return initialCurrency
    }
    return baseCurrency
  }, [initialCurrency, baseCurrency, currencies, rates])

  const handleSelectCurrency = useCallback((next: string) => {
    const secure = typeof location !== 'undefined' && location.protocol === 'https:' ? '; Secure' : ''
    document.cookie = `${CURRENCY_COOKIE_NAME}=${encodeURIComponent(next)}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`
    router.refresh()
  }, [router])

  return (
    <DisplayLocaleContext.Provider value={locale}>
      <DisplayCurrencyProvider
        baseCurrency={baseCurrency}
        initialCurrency={normalizedInitial}
        currencies={menuCurrencies}
        rates={rates}
        renderedAt={renderedAt}
        onSelectCurrency={handleSelectCurrency}
      >
        {children}
      </DisplayCurrencyProvider>
    </DisplayLocaleContext.Provider>
  )
}

export function useDisplayPrices(): DisplayPricesContextValue {
  const locale = useContext(DisplayLocaleContext)
  const ctx = useOptionalDisplayCurrency()
  const formatAmount = useFormattedDisplayPrice(locale)

  return useMemo<DisplayPricesContextValue>(() => {
    if (!ctx) {
      return {
        locale,
        currency: 'USD',
        baseCurrency: 'USD',
        currencies: ['USD'],
        rates: [],
        activeRate: null,
        missingRate: false,
        formatAmount,
      }
    }

    const { baseCurrency, targetCurrency, selectedCurrency, currencies, rates, activeRate, missingRate } = ctx
    return {
      locale,
      currency: missingRate && targetCurrency ? targetCurrency : selectedCurrency,
      baseCurrency,
      currencies,
      rates,
      activeRate,
      missingRate,
      formatAmount,
    }
  }, [ctx, locale, formatAmount])
}

const localeOptions = supportedLocales.map(code => ({ code, name: localeLabels[code] }))

export function RegionMenu() {
  const router = useRouter()
  const locale = useContext(DisplayLocaleContext)
  const { baseCurrency, selectedCurrency, targetCurrency, missingRate, currencies, rates, chooseCurrency } = useDisplayCurrency()

  const availableCurrencies = useMemo(
    () => new Set([baseCurrency, ...rates.map(r => r.currency)]),
    [baseCurrency, rates],
  )

  return (
    <SharedRegionMenu
      locale={locale}
      locales={localeOptions}
      onLocaleChange={next => {
        if (!supportedLocales.includes(next as ResellerLocale) || next === locale) return
        const secure = typeof location !== 'undefined' && location.protocol === 'https:' ? '; Secure' : ''
        document.cookie = `${LOCALE_COOKIE_NAME}=${encodeURIComponent(next)}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`
        router.refresh()
      }}
      selectedCurrency={missingRate && targetCurrency ? targetCurrency : selectedCurrency}
      currencies={currencies}
      availableCurrencies={availableCurrencies}
      onCurrencyChange={chooseCurrency}
    />
  )
}
