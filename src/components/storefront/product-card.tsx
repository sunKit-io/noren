'use client'

import Link from 'next/link'
import { useMemo } from 'react'
import { Text } from '@mantine/core'
import { formatMoney } from '@misebako/sdk/money'
import type { ResellerCatalogItem, ResellerLocale } from '@misebako/sdk/schemas'
import { ProductCard, ProductCardGrid, ProductCardPrice, StockBadge as SharedStockBadge } from '@misebako/ui/catalog'
import { useExpiryClock, useOfferClock } from '@misebako/ui/offer-price'
import { OfferPriceText } from '@/components/checkout/checkout-amounts'
import { useDisplayPrices } from '@/components/layout/display-currency'
import { useNorenMessages } from '@/i18n/context'
import {
  itemDisplayName,
  itemImages,
  productUrl,
  stockBadgeState,
  type StockOffer,
} from '@/shared/catalog'

export function useCatalogClock(intervalMs = 1000) {
  return useOfferClock(undefined, intervalMs)
}

export function StockBadge({
  item,
  nowMs = null,
}: {
  item: StockOffer
  locale?: ResellerLocale
  nowMs?: number | null
}) {
  const msgs = useNorenMessages()
  const t = msgs.storefront
  const state = stockBadgeState(item, nowMs)
  const tone = state === 'stalePriceLabel' ? 'stale'
    : state === 'outOfStock' || state === 'backorder' ? 'unavailable' : 'available'
  const label = typeof state === 'object' ? t.stockRemaining(state.remaining)
    : state === 'manual' ? msgs.product.fulfillmentMode.MANUAL : t[state]
  return <SharedStockBadge tone={tone}>{label}</SharedStockBadge>
}

export function ProductCards({
  items,
  locale,
  compact = false,
  headingOrder = 2,
}: {
  items: ResellerCatalogItem[]
  locale: ResellerLocale
  compact?: boolean
  headingOrder?: 2 | 3
}) {
  const t = useNorenMessages().storefront
  const { baseCurrency, activeRate } = useDisplayPrices()
  const deadlines = useMemo(() => items.map(item => item.priceUntil), [items])
  const nowMs = useExpiryClock(undefined, deadlines)

  return (
    <ProductCardGrid compact={compact}>
      {items.map((item, index) => (
        <ProductCard
          key={item.skuId}
          LinkComponent={Link}
          href={productUrl(item)}
          title={itemDisplayName(item)}
          subtitle={item.productName ? item.skuTitle : null}
          description={item.description}
          image={itemImages(item)[0]}
          priority={index < 3}
          headingOrder={headingOrder}
          stock={stockBadgeState(item, nowMs) !== 'inStock' && <StockBadge item={item} locale={locale} nowMs={nowMs} />}
          price={
            <ProductCardPrice
              reference={item.retailUnitMinor !== null && activeRate
                ? formatMoney(BigInt(item.retailUnitMinor), baseCurrency, locale)
                : null}
            >
              {item.retailUnitMinor !== null ? (
                <OfferPriceText
                  minor={item.retailUnitMinor}
                  compareAtMinor={item.compareAtUnitMinor}
                  size="xl"
                  fw={700}
                  showBaseWhenConverted={false}
                />
              ) : (
                <Text size="md" fw={600}>
                  {t.dynamicPriceLabel}
                </Text>
              )}
            </ProductCardPrice>
          }
        />
      ))}
    </ProductCardGrid>
  )
}
