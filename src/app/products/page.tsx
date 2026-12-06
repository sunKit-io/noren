import type { Metadata } from 'next'
import { UnavailableView } from '@/components/layout/noren-shell'
import { ProductDirectory, type ProductSort } from '@/components/storefront/product-grid'
import { norenMessages } from '@/i18n'
import { getRequestCatalog } from '@/server/edge-cache'
import { getServerLocale } from '@/server/request-context'

export const dynamic = 'force-dynamic'

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getServerLocale()
  return { title: norenMessages[locale].nav.products }
}

function parseSort(raw?: string): ProductSort {
  if (raw === 'price_asc' || raw === 'price_desc') return raw
  return 'featured'
}

export default async function ProductsPage({
  searchParams,
}: {
  searchParams: Promise<{ locale?: string; category?: string; q?: string; sort?: string; inStock?: string }>
}) {
  const sp = await searchParams
  const locale = await getServerLocale(sp.locale)
  const result = await getRequestCatalog(locale)

  if (result.state !== 'ok') {
    return <UnavailableView locale={locale} reason={result.reason} />
  }

  return (
    <ProductDirectory
      catalog={result.catalog}
      locale={locale}
      initialCategory={sp.category ?? null}
      initialQuery={sp.q ?? ''}
      initialSort={parseSort(sp.sort)}
      initialInStock={sp.inStock === '1' || sp.inStock === 'true'}
    />
  )
}
