import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { UnavailableView } from '@/components/layout/noren-shell'
import { ProductCheckout } from '@/components/checkout/product-checkout'
import { loadSharedBuyerMessages } from '@/i18n/shared-server'
import { getRequestCatalog } from '@/server/edge-cache'
import { getServerLocale, getServerPreferences } from '@/server/request-context'
import { itemDisplayName } from '@/shared/catalog'

export const dynamic = 'force-dynamic'

type Props = {
  params: Promise<{ skuId: string }>
  searchParams: Promise<{ locale?: string; qty?: string; replaceQuote?: string }>
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { skuId } = await params
  const locale = await getServerLocale()
  const [shared, result] = await Promise.all([loadSharedBuyerMessages(locale), getRequestCatalog(locale)])
  const title = shared.checkoutFlow.pageTitle
  const item = result.state === 'ok' ? result.catalog.items.find(i => i.skuId === decodeURIComponent(skuId)) : undefined
  return { title: item ? `${title} - ${itemDisplayName(item)}` : title, robots: { index: false, follow: false } }
}

export default async function ProductCheckoutPage({ params, searchParams }: Props) {
  const [{ skuId: rawSkuId }, sp] = await Promise.all([params, searchParams])
  const skuId = decodeURIComponent(rawSkuId)
  const prefs = await getServerPreferences(sp.locale)
  const result = await getRequestCatalog(prefs.locale)

  if (result.state !== 'ok') {
    return <UnavailableView locale={prefs.locale} reason={result.reason} />
  }

  const item = result.catalog.items.find(i => i.skuId === skuId)
  if (!item) notFound()

  const qty = sp.qty && /^(?:[1-9]\d?|100)$/.test(sp.qty) ? Number(sp.qty) : 1
  return (
    <ProductCheckout
      key={item.skuId}
      item={item}
      affiliateEnabled={result.catalog.store.affiliateEnabled}
      locale={prefs.locale}
      initialQuantity={qty}
      initialReferralCode={prefs.initialReferralCode}
      replacePriceRequestId={sp.replaceQuote ?? null}
    />
  )
}
