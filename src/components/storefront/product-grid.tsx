'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useMemo, useState } from 'react'
import { Button, Checkbox, NativeSelect, Text } from '@mantine/core'
import type { ResellerCatalogResponse, ResellerLocale } from '@misebako/sdk/schemas'
import { PackageOpen } from 'lucide-react'
import {
  CatalogHeader,
  CatalogLayout,
  CatalogSearchInput,
  CategorySidebar,
  EmptyStatePanel,
  FeaturedSection,
} from '@misebako/ui/catalog'
import { useExpiryClock } from '@misebako/ui/offer-price'
import { useDisplayPrices } from '@/components/layout/display-currency'
import { useNorenMessages } from '@/i18n/context'
import { isAvailableForOrder, isOfferStale, representatives } from '@/shared/catalog'
import { ProductCards } from './product-card'

export type ProductSort = 'featured' | 'price_asc' | 'price_desc'

export function HomeProducts({
  catalog,
  locale,
}: {
  catalog: ResellerCatalogResponse
  locale: ResellerLocale
}) {
  const msgs = useNorenMessages()
  const t = msgs.storefront
  const regionT = msgs.region
  const { currency, baseCurrency, missingRate } = useDisplayPrices()
  const featured = useMemo(() => {
    const flagged = catalog.items.filter(item => item.featured)
    const source = flagged.length > 0
      ? [...flagged].sort((a, b) => (a.featuredRank ?? Number.MAX_SAFE_INTEGER) - (b.featuredRank ?? Number.MAX_SAFE_INTEGER))
      : catalog.items
    return representatives(source).slice(0, 6)
  }, [catalog.items])

  return (
    <FeaturedSection LinkComponent={Link} id="featured-products" title={t.featured} viewAllHref="/products" viewAllLabel={t.viewAll}>
      {featured.length === 0 ? (
        <EmptyStatePanel
          icon={<PackageOpen aria-hidden="true" />}
          title={t.emptyFeatured}
          description={t.emptyCatalogHint}
          actions={
            <Button component={Link} href="/products" variant="default">
              {t.viewAll}
            </Button>
          }
        />
      ) : (
        <>
          <ProductCards items={featured} locale={locale} headingOrder={3} />
          {missingRate && (
            <Text size="sm" c="dimmed">
              {regionT.missingRate(currency, baseCurrency)}
            </Text>
          )}
        </>
      )}
    </FeaturedSection>
  )
}

export function ProductDirectory({
  catalog,
  locale,
  initialCategory,
  initialQuery,
  initialSort = 'featured',
  initialInStock = false,
}: {
  catalog: ResellerCatalogResponse
  locale: ResellerLocale
  initialCategory: string | null
  initialQuery: string
  initialSort?: ProductSort
  initialInStock?: boolean
}) {
  const router = useRouter()
  const msgs = useNorenMessages()
  const t = msgs.storefront
  const regionT = msgs.region
  const { currency, baseCurrency, missingRate } = useDisplayPrices()

  const [selectedCategory, setSelectedCategory] = useState<string | null>(initialCategory)
  const [search, setSearch] = useState(initialQuery)
  const [sortBy, setSortBy] = useState<ProductSort>(initialSort)
  const [inStockOnly, setInStockOnly] = useState(initialInStock)

  const expiryDeadlines = useMemo(
    () => (inStockOnly ? catalog.items.map(item => item.priceUntil) : []),
    [inStockOnly, catalog.items],
  )
  const nowMs = useExpiryClock(undefined, expiryDeadlines)

  useEffect(() => {
    setSelectedCategory(initialCategory)
  }, [initialCategory])

  useEffect(() => {
    setSearch(initialQuery)
  }, [initialQuery])

  useEffect(() => {
    setSortBy(initialSort)
  }, [initialSort])

  useEffect(() => {
    setInStockOnly(initialInStock)
  }, [initialInStock])

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase()
    const matched = catalog.items.filter(item => {
      if (selectedCategory && item.categorySlug !== selectedCategory) return false
      if (inStockOnly) {
        const stale = item.priceUnavailable || (nowMs !== null && isOfferStale(item, nowMs))
        if (stale || !isAvailableForOrder(item)) return false
      }
      if (!q) return true
      return (
        item.title.toLowerCase().includes(q)
        || (item.productName?.toLowerCase().includes(q) ?? false)
        || (item.skuTitle?.toLowerCase().includes(q) ?? false)
        || item.description.toLowerCase().includes(q)
        || (item.categoryName?.toLowerCase().includes(q) ?? false)
      )
    })

    const reps = representatives(matched)
    if (sortBy === 'price_asc' || sortBy === 'price_desc') {
      const dir = sortBy === 'price_asc' ? 1 : -1
      return [...reps].sort((a, b) => {
        if (a.retailUnitMinor === null && b.retailUnitMinor === null) return 0
        if (a.retailUnitMinor === null) return 1
        if (b.retailUnitMinor === null) return -1
        const diff = BigInt(a.retailUnitMinor) - BigInt(b.retailUnitMinor)
        return diff === 0n ? 0 : (diff < 0n ? -1 : 1) * dir
      })
    }

    return [...reps].sort((a, b) => {
      if (a.featured && !b.featured) return -1
      if (!a.featured && b.featured) return 1
      return (a.featuredRank ?? Number.MAX_SAFE_INTEGER) - (b.featuredRank ?? Number.MAX_SAFE_INTEGER)
    })
  }, [catalog.items, selectedCategory, inStockOnly, nowMs, search, sortBy])

  function productsHref(next: { category?: string | null; q?: string; sort?: ProductSort; inStock?: boolean }) {
    const params = new URLSearchParams()
    const cat = next.category !== undefined ? next.category : selectedCategory
    const term = (next.q !== undefined ? next.q : search).trim()
    const nextSort = next.sort !== undefined ? next.sort : sortBy
    const stock = next.inStock !== undefined ? next.inStock : inStockOnly
    if (cat) params.set('category', cat)
    if (term) params.set('q', term)
    if (nextSort !== 'featured') params.set('sort', nextSort)
    if (stock) params.set('inStock', '1')
    const qs = params.toString()
    return qs ? `/products?${qs}` : '/products'
  }

  function syncUrl(next: { category?: string | null; q?: string; sort?: ProductSort; inStock?: boolean }) {
    router.replace(productsHref(next), { scroll: false })
  }

  function handleClear() {
    setSelectedCategory(null)
    setSearch('')
    setSortBy('featured')
    setInStockOnly(false)
    router.replace('/products', { scroll: false })
  }

  const hasCategories = catalog.categories.length > 0
  const activeCategoryName = catalog.categories.find(cat => cat.slug === selectedCategory)?.name

  return (
    <CatalogLayout
      sidebar={hasCategories && (
        <CategorySidebar
          LinkComponent={Link}
          linkProps={{ scroll: false }}
          title={t.categories}
          links={[{ slug: null, name: t.allCategories }, ...catalog.categories].map(cat => ({
            key: cat.slug ?? '',
            label: cat.name,
            href: productsHref({ category: cat.slug }),
            active: selectedCategory === cat.slug,
            onClick: () => setSelectedCategory(cat.slug),
          }))}
        />
      )}
    >
      <CatalogHeader
        title={activeCategoryName ?? msgs.nav.products}
        resultText={t.resultCount(filteredItems.length.toLocaleString(locale))}
        controls={
          <>
            <Checkbox
              label={t.inStockOnly}
              checked={inStockOnly}
              onChange={e => {
                const checked = e.currentTarget.checked
                setInStockOnly(checked)
                syncUrl({ inStock: checked })
              }}
            />
            <NativeSelect
              aria-label={t.sortLabel}
              size="sm"
              value={sortBy}
              onChange={e => {
                const val = e.currentTarget.value as ProductSort
                setSortBy(val)
                syncUrl({ sort: val })
              }}
              data={[
                { value: 'featured', label: t.sortFeatured },
                { value: 'price_asc', label: t.sortPriceAsc },
                { value: 'price_desc', label: t.sortPriceDesc },
              ]}
            />
          </>
        }
        search={
          <form
            action="/products"
            role="search"
            className="misebako-catalog-search"
            onSubmit={e => {
              e.preventDefault()
              syncUrl({})
            }}
          >
            {selectedCategory && <input type="hidden" name="category" value={selectedCategory} />}
            {sortBy !== 'featured' && <input type="hidden" name="sort" value={sortBy} />}
            {inStockOnly && <input type="hidden" name="inStock" value="1" />}
            <CatalogSearchInput
              value={search}
              onChange={setSearch}
              label={t.searchAction}
              placeholder={t.searchPlaceholder}
              clearLabel={t.clearSearch}
            />
          </form>
        }
      />

      {filteredItems.length === 0 ? (
        <EmptyStatePanel
          icon={<PackageOpen aria-hidden="true" />}
          withIndicatorBackground
          title={
            catalog.items.length
              ? (search.trim() ? t.noSearchMatchesFor(search.trim()) : t.noSearchMatches)
              : t.emptyCatalog
          }
          description={!catalog.items.length ? t.emptyCatalogHint : undefined}
          actions={catalog.items.length > 0 ? (
            <Button variant="default" onClick={handleClear}>
              {t.clearFilters}
            </Button>
          ) : (
            <Button component={Link} href="/help" variant="default">
              {t.heroSecondaryCta}
            </Button>
          )}
        />
      ) : (
        <>
          <ProductCards items={filteredItems} locale={locale} compact headingOrder={2} />
          {missingRate && (
            <Text size="sm" c="dimmed">
              {regionT.missingRate(currency, baseCurrency)}
            </Text>
          )}
        </>
      )}
    </CatalogLayout>
  )
}
