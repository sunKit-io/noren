import type { Metadata } from 'next'
import { notFound, redirect } from 'next/navigation'
import { UnavailableView } from '@/components/layout/noren-shell'
import { ProductDetails } from '@/components/storefront/product-detail'
import { getRequestCatalog } from '@/server/edge-cache'
import { getServerLocale, getServerPreferences } from '@/server/request-context'
import { checkoutPath, isAvailableForOrder, itemDisplayName, itemImages, variantsForProduct } from '@/shared/catalog'

export const dynamic = 'force-dynamic'

export async function generateMetadata({
  params,
}: {
  params: Promise<{ productId: string }>
}): Promise<Metadata> {
  const { productId } = await params
  const locale = await getServerLocale()
  const result = await getRequestCatalog(locale)
  if (result.state !== 'ok') return {}
  const variants = variantsForProduct(result.catalog.items, decodeURIComponent(productId))
  const first = variants[0]
  if (!first) return {}
  const title = itemDisplayName(first)
  const imgs = itemImages(first)
  return {
    title,
    description: first.description,
    openGraph: {
      title,
      description: first.description || undefined,
      images: imgs[0] ? [{ url: imgs[0].url }] : undefined,
    },
  }
}

export default async function ProductGroupPage({
  params,
  searchParams,
}: {
  params: Promise<{ productId: string }>
  searchParams: Promise<{ locale?: string; sku?: string; image?: string; replaceQuote?: string; qty?: string }>
}) {
  const [{ productId: rawProductId }, sp] = await Promise.all([params, searchParams])
  const productId = decodeURIComponent(rawProductId)
  const prefs = await getServerPreferences(sp.locale)
  const result = await getRequestCatalog(prefs.locale)

  if (result.state !== 'ok') {
    return <UnavailableView locale={prefs.locale} reason={result.reason} />
  }

  const variants = variantsForProduct(result.catalog.items, productId)
  if (variants.length === 0) {
    notFound()
  }

  const activeItem =
    (sp.sku ? variants.find(v => v.skuId === sp.sku) : undefined)
    ?? variants.find(v => isAvailableForOrder(v))
    ?? variants[0]!

  // Older links opened checkout in a dialog on the product page; it is its own page now.
  if (sp.replaceQuote || sp.qty) {
    redirect(checkoutPath(activeItem.skuId, { qty: sp.qty, replaceQuote: sp.replaceQuote }))
  }

  return (
    <ProductDetails
      variants={variants}
      activeItem={activeItem}
      locale={prefs.locale}
      initialImageId={sp.image ?? null}
    />
  )
}
