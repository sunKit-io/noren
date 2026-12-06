import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { ResellerClientError } from '@misebako/sdk/client'
import type { ResellerOrderDetailResponse } from '@misebako/sdk/schemas'
import { z } from 'zod'
import { norenMessages } from '@/i18n'
import { getRequestCatalog } from '@/server/edge-cache'
import { getResellerClient } from '@/server/env'
import { getServerLocale } from '@/server/request-context'
import { readBuyerToken } from '@/server/session-cookies'
import { OrderDetailClient } from './order-detail-client'

export const dynamic = 'force-dynamic'

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getServerLocale()
  return { title: norenMessages[locale].orders.title }
}

export default async function OrderDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ locale?: string; grant?: string }>
}) {
  const [{ id }, sp] = await Promise.all([params, searchParams])
  if (!z.uuid().safeParse(id).success) {
    notFound()
  }

  const locale = await getServerLocale(sp.locale)
  const [catalogRes, buyerToken] = await Promise.all([getRequestCatalog(locale), readBuyerToken()])
  const rawStore = catalogRes.state === 'ok' ? catalogRes.catalog.store : null
  const store = rawStore ? { id: rawStore.id, botCheck: rawStore.botCheck } : null

  let detail: ResellerOrderDetailResponse | null = null
  if (buyerToken && !sp.grant) {
    const client = getResellerClient(locale)
    if (client) {
      try {
        detail = await client.getBuyerOrder(id, buyerToken)
      } catch (err) {
        if (err instanceof ResellerClientError) {
          if (err.status === 404) notFound()
          if (err.status !== 401) throw err
        } else {
          throw err
        }
      }
    }
  }

  return (
    <OrderDetailClient
      locale={locale}
      store={store}
      orderId={id}
      detail={detail}
      initialGrant={sp.grant ?? null}
    />
  )
}
