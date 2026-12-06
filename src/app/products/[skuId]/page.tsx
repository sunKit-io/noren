import type { Metadata } from 'next'
import { notFound, redirect } from 'next/navigation'
import { UnavailableView } from '@/components/layout/noren-shell'
import { ProductDetails } from '@/components/storefront/product-detail'
import { getRequestCatalog } from '@/server/edge-cache'
import { getServerLocale, getServerPreferences } from '@/server/request-context'
import { checkoutPath, itemDisplayName, itemImages, productUrl } from '@/shared/catalog'

export const dynamic = 'force-dynamic'

export async function generateMetadata({
  params,
}: {
  params: Promise<{ skuId: string }>
}): Promise<Metadata> {
  const { skuId } = await params
  const locale = await getServerLocale()
  const result = await getRequestCatalog(locale)
  if (result.state !== 'ok') return {}
  const item = result.catalog.items.find(i => i.skuId === decodeURIComponent(skuId))
  if (!item) return {}
  const title = itemDisplayName(item)
  const imgs = itemImages(item)
  return {
    title,
    description: item.description,
    openGraph: {
      title,
      description: item.description || undefined,
      images: imgs[0] ? [{ url: imgs[0].url }] : undefined,
    },
  }
}

export default async function ProductDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ skuId: string }>
  searchParams: Promise<{ locale?: string; image?: string; replaceQuote?: string; qty?: string }>
}) {
  const [{ skuId: rawSkuId }, sp] = await Promise.all([params, searchParams])
  const skuId = decodeURIComponent(rawSkuId)
  const prefs = await getServerPreferences(sp.locale)
  const result = await getRequestCatalog(prefs.locale)

  if (result.state !== 'ok') {
    return <UnavailableView locale={prefs.locale} reason={result.reason} />
  }

  const item = result.catalog.items.find(i => i.skuId === skuId)
  if (!item) {
    notFound()
  }

  // Older links opened checkout in a dialog on the product page; it is its own page now.
  if (sp.replaceQuote || sp.qty) {
    redirect(checkoutPath(item.skuId, { qty: sp.qty, replaceQuote: sp.replaceQuote }))
  }

  if (item.productId) {
    const extra = new URLSearchParams()
    if (sp.image) extra.set('image', sp.image)
    const suffix = extra.size ? `&${extra.toString()}` : ''
    redirect(productUrl(item) + suffix)
  }

  return (
    <ProductDetails
      variants={[item]}
      activeItem={item}
      locale={prefs.locale}
      initialImageId={sp.image ?? null}
    />
  )
}
