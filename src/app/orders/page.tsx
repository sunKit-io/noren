import type { Metadata } from 'next'
import { ResellerClientError } from '@misebako/sdk/client'
import type { ResellerBuyerOrdersResponse } from '@misebako/sdk/schemas'
import { norenMessages } from '@/i18n'
import { getRequestCatalog } from '@/server/edge-cache'
import { getResellerClient } from '@/server/env'
import { getServerLocale } from '@/server/request-context'
import { readBuyerToken } from '@/server/session-cookies'
import { OrdersClient } from './orders-client'

export const dynamic = 'force-dynamic'

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getServerLocale()
  return { title: norenMessages[locale].orders.title }
}

export default async function OrdersPage({
  searchParams,
}: {
  searchParams: Promise<{ locale?: string; grant?: string; orderId?: string; cartCheckoutId?: string }>
}) {
  const sp = await searchParams
  const locale = await getServerLocale(sp.locale)
  const [catalogRes, buyerToken] = await Promise.all([getRequestCatalog(locale), readBuyerToken()])
  const rawStore = catalogRes.state === 'ok' ? catalogRes.catalog.store : null
  const store = rawStore
    ? {
        ...rawStore,
        notice: null,
        supportEmail: null,
        socialLinks: {},
        hero: null,
        iconUrl: null,
        aboutPage: null,
        privacyPage: null,
        faq: null,
        displayRates: [],
      }
    : null

  const initialSearchOrderId = !sp.grant && sp.orderId ? sp.orderId.trim() : null
  let ordersData: ResellerBuyerOrdersResponse | null = null
  if (buyerToken && !sp.grant) {
    const client = getResellerClient(locale)
    if (client) {
      try {
        ordersData = await client.listBuyerOrders(
          buyerToken,
          initialSearchOrderId ? { q: initialSearchOrderId } : undefined,
        )
      } catch (err) {
        if (!(err instanceof ResellerClientError && err.status === 401)) {
          throw err
        }
      }
    }
  }

  return (
    <OrdersClient
      locale={locale}
      store={store}
      initialOrders={ordersData}
      initialGrant={sp.grant ?? null}
      cartCheckoutId={sp.cartCheckoutId ?? null}
      initialOrderId={sp.orderId ?? null}
      initialSearchOrderId={initialSearchOrderId}
    />
  )
}
