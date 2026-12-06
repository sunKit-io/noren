import {
  collapseProductRepresentatives,
  getOfferQuantityLimit,
  isConfigurableOffer,
  isOfferAvailable,
  isOfferStale,
  productPath,
  resolveDeliveryKind,
  resolveStockBadgeState,
  sortProductVariants,
  splitVariantOptionsAndModes,
} from '@misebako/sdk/catalog-helpers'
import { activeSocialLinks } from '@misebako/sdk/social-links'
import type { ResellerCatalogItem, ResellerProductImage } from '@misebako/sdk/schemas'
import type { DeliveryKind } from '@misebako/ui/delivery-note'

export {
  activeSocialLinks,
  getOfferQuantityLimit,
  isOfferAvailable,
  isOfferStale,
  splitVariantOptionsAndModes,
}

export function itemDisplayName(item: Pick<ResellerCatalogItem, 'productName' | 'skuTitle' | 'title'>): string {
  return item.productName ?? item.skuTitle ?? item.title
}

export function itemVariantTitle(item: Pick<ResellerCatalogItem, 'skuTitle' | 'title'>): string {
  return item.skuTitle?.trim() || item.title
}

export function itemImages(item: Pick<ResellerCatalogItem, 'images'>): ResellerProductImage[] {
  return Array.isArray(item.images) ? item.images : []
}

export function productUrl(item: Pick<ResellerCatalogItem, 'skuId' | 'productId'>): string {
  return productPath(item)
}

/** The product's checkout page, optionally with a starting quantity or a cart quote to replace. */
export function checkoutPath(skuId: string, options: { qty?: number | string | null; replaceQuote?: string | null } = {}): string {
  const query = new URLSearchParams()
  if (options.qty) query.set('qty', String(options.qty))
  if (options.replaceQuote) query.set('replaceQuote', options.replaceQuote)
  return `/products/${encodeURIComponent(skuId)}/checkout${query.size ? `?${query}` : ''}`
}

export function isConfigurableItem(
  item: Pick<ResellerCatalogItem, 'quoteForm' | 'pricingMode' | 'fulfillmentMode'>,
): boolean {
  return isConfigurableOffer(item)
}

export function isAvailableForOrder(
  item: Pick<ResellerCatalogItem, 'inStock' | 'availableCount' | 'allowBackorder' | 'priceUnavailable'>,
): boolean {
  return isOfferAvailable(item)
}

export type StockOffer = Pick<ResellerCatalogItem,
  'inStock' | 'availableCount' | 'allowBackorder' | 'pricingMode' | 'merchantFixedPrice' | 'priceUntil' | 'priceUnavailable' | 'fulfillmentMode'>

export function stockBadgeState(item: StockOffer, nowMs: number | null) {
  return resolveStockBadgeState(item, nowMs)
}

export function deliveryKind(item: Pick<ResellerCatalogItem, 'fulfillmentMode' | 'availableCount' | 'allowBackorder'>): DeliveryKind | null {
  return resolveDeliveryKind(item)
}

export function quantityLimit(
  item: Pick<ResellerCatalogItem, 'purchaseMode' | 'inStock' | 'availableCount' | 'allowBackorder' | 'priceUnavailable'>,
): number {
  return getOfferQuantityLimit(item)
}

export function variantsForProduct(items: ResellerCatalogItem[], productId: string): ResellerCatalogItem[] {
  return sortProductVariants(items.filter(item => item.productId === productId))
}

export function representatives(items: ResellerCatalogItem[]): ResellerCatalogItem[] {
  return collapseProductRepresentatives(items)
}
