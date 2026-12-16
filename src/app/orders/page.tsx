import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { ResellerClientError } from '@misebako/sdk/client'
import type { ResellerBuyerOrdersResponse } from '@misebako/sdk/schemas'
import { norenMessages } from '@/i18n'
import { getRequestCatalog } from '@/server/edge-cache'
import { getResellerClient } from '@/server/env'
import { getServerLocale } from '@/server/request-context'
import { readBuyerToken } from '@/server/session-cookies'
import { ordersHref, ordersQuery } from '@/shared/order-history'
import { OrdersClient } from './orders-client'

export const dynamic = 'force-dynamic'

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getServerLocale()
  return { title: norenMessages[locale].orders.title }
}

export default async function OrdersPage({
  searchParams,
}: {
  searchParams: Promise<{ locale?: string; grant?: string; orderId?: string; cartCheckoutId?: string; status?: string; page?: string; q?: string }>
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

  const query = ordersQuery(sp)
  let ordersData: ResellerBuyerOrdersResponse | null = null
  if (buyerToken && !sp.grant) {
    const client = getResellerClient(locale)
    if (client) {
      try {
        ordersData = await client.listBuyerOrders(buyerToken, { tab: query.tab, page: query.page, order: query.orderId, q: query.q })
      } catch (err) {
        if (!(err instanceof ResellerClientError && err.status === 401)) {
          throw err
        }
      }
    }
  }

  // A page past the end, or an order that is not on the asked tab, lands on where it really is.
  // A server without pages yet answers without `page`; show what it sent. A search keeps its text in the
  // address, and a whole id it found opens from that text, not from `orderId`.
  const linked = query.q ? undefined : ordersData?.linkedOrder
  if (ordersData?.page && !sp.locale && (ordersData.page !== query.page || ordersData.tab !== query.tab || linked !== query.orderId
    || (sp.q !== undefined && sp.q !== query.q))) {
    redirect(ordersHref(ordersData.tab ?? 'ALL', ordersData.page, linked, query.q))
  }

  return (
    <OrdersClient
      locale={locale}
      store={store}
      initialOrders={ordersData}
      initialGrant={sp.grant ?? null}
      cartCheckoutId={sp.cartCheckoutId ?? null}
      initialOrderId={sp.orderId ?? null}
      query={query}
    />
  )
}
