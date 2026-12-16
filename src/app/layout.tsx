import type { Metadata } from 'next'
import { Suspense, type ReactNode } from 'react'
import '@mantine/core/styles.css'
import '@misebako/ui/styles.css'
import { ColorSchemeScript, mantineHtmlProps } from '@mantine/core'
import { AppearanceProvider } from '@misebako/ui/appearance-provider'
import { misebakoTheme } from '@misebako/ui/theme'
import { CartProvider } from '@/components/checkout/cart-provider'
import { DisplayPricesProvider } from '@/components/layout/display-currency'
import { NorenAppShell, type ResellerStoreHeaderInfo } from '@/components/layout/noren-shell'
import { RouteProgress } from '@/components/layout/route-progress'
import { BuyerProvider } from '@/components/orders/buyer-provider'
import { norenMessages } from '@/i18n'
import { EnUsLocaleProvider } from '@/i18n/locale-en-us'
import { ZhCnLocaleProvider } from '@/i18n/locale-zh-cn'
import { ZhHkLocaleProvider } from '@/i18n/locale-zh-hk'
import { getRequestCatalog } from '@/server/edge-cache'
import { getServerPreferences } from '@/server/request-context'
import { readBuyerToken } from '@/server/session-cookies'

export async function generateMetadata(): Promise<Metadata> {
  const { locale } = await getServerPreferences()
  const catalogRes = await getRequestCatalog(locale)
  const store = catalogRes.state === 'ok' ? catalogRes.catalog.store : null
  const storeName = store?.name ?? norenMessages[locale].nav.defaultStoreName
  const iconUrl = store?.iconUrl?.trim() || null
  return {
    title: {
      default: storeName,
      template: `%s - ${storeName}`,
    },
    description: norenMessages[locale].footer.description,
    icons: {
      icon: iconUrl
        ? { url: iconUrl, type: 'image/png', sizes: '64x64' }
        : { url: '/store-default.svg', type: 'image/svg+xml' },
    },
  }
}

function renderLocaleProvider(locale: string, children: ReactNode) {
  switch (locale) {
    case 'zh-CN':
      return <ZhCnLocaleProvider>{children}</ZhCnLocaleProvider>
    case 'zh-HK':
      return <ZhHkLocaleProvider>{children}</ZhHkLocaleProvider>
    case 'en-US':
    default:
      return <EnUsLocaleProvider>{children}</EnUsLocaleProvider>
  }
}

export default async function RootLayout({ children }: { children: ReactNode }) {
  const [prefs, buyerToken] = await Promise.all([getServerPreferences(), readBuyerToken()])
  const catalogRes = await getRequestCatalog(prefs.locale)
  const catalog = catalogRes.state === 'ok' ? catalogRes.catalog : null
  const headerStore: ResellerStoreHeaderInfo | null = catalog
    ? {
        name: catalog.store.name,
        notice: catalog.store.notice,
        domain: catalog.store.domain,
        supportEmail: catalog.store.supportEmail,
        socialLinks: catalog.store.socialLinks,
        hero: catalog.store.hero,
      }
    : null
  const baseCurrency = catalog?.store.currency ?? 'USD'
  const rates = catalog?.store.displayRates ?? []
  const currencies = Array.from(new Set([baseCurrency, ...rates.map(r => r.currency)]))
  const hasBuyerSession = Boolean(buyerToken)
  const hasQuoteSession = Boolean(prefs.quoteSessionToken)

  return (
    <html lang={prefs.locale} {...mantineHtmlProps}>
      <head><ColorSchemeScript defaultColorScheme="auto" /></head>
      <body>
        <AppearanceProvider theme={misebakoTheme} legacyCookieName="noren_scheme">
          <Suspense fallback={null}>
            <RouteProgress label={norenMessages[prefs.locale].nav.loadingPage} />
          </Suspense>
          {renderLocaleProvider(
            prefs.locale,
            <DisplayPricesProvider
              locale={prefs.locale}
              baseCurrency={baseCurrency}
              initialCurrency={prefs.currency}
              currencies={currencies}
              rates={rates}
              renderedAt={Date.now()}
            >
              <BuyerProvider locale={prefs.locale} hasBuyerSession={hasBuyerSession}>
                <CartProvider hasQuoteSession={hasQuoteSession}>
                  <NorenAppShell locale={prefs.locale} store={headerStore}>
                    {children}
                  </NorenAppShell>
                </CartProvider>
              </BuyerProvider>
            </DisplayPricesProvider>,
          )}
        </AppearanceProvider>
      </body>
    </html>
  )
}
