import type { ResellerCatalogItem, ResellerCheckoutLineInput, ResellerQuotedSnapshot } from '@misebako/sdk/schemas'
import type { CartLine } from './cart-codec.ts'
import { isAvailableForOrder, isConfigurableItem, isOfferStale, quantityLimit } from './catalog.ts'

export function fixedCartRow(line: CartLine, item: ResellerCatalogItem | undefined, nowMs: number | null) {
  const stale = Boolean(item && (item.priceUnavailable || (nowMs !== null && isOfferStale(item, nowMs))))
  const maxQty = item && !stale && item.retailUnitMinor !== null && !isConfigurableItem(item) && isAvailableForOrder(item)
    ? quantityLimit(item)
    : 0
  const overLimit = maxQty > 0 && line.quantity > maxQty
  const subtotal = item && item.retailUnitMinor !== null && maxQty > 0 && !overLimit
    ? BigInt(item.retailUnitMinor) * BigInt(line.quantity)
    : null
  return { line, item, stale, maxQty, overLimit, subtotal }
}

export function currentCartQuote(quote: ResellerQuotedSnapshot, nowMs: number | null) {
  return quote.available && (nowMs === null || Date.parse(quote.expiresAt) > nowMs)
}

export function cartSelection(
  rows: ReturnType<typeof fixedCartRow>[],
  quotes: ResellerQuotedSnapshot[],
  unchecked: ReadonlySet<string>,
  nowMs: number | null,
) {
  const selectableKeys: string[] = []
  const items: ResellerCheckoutLineInput[] = []
  let totalUnits = 0
  let subtotal = 0n
  let hasStockConflict = false
  for (const quote of quotes) {
    if (!currentCartQuote(quote, nowMs)) continue
    const key = `q:${quote.priceRequestId}`
    selectableKeys.push(key)
    if (unchecked.has(key)) continue
    items.push({ skuId: quote.skuId, quantity: 1, priceRequestId: quote.priceRequestId })
    totalUnits++
    subtotal += BigInt(quote.total)
  }
  for (const row of rows) {
    if (!row.maxQty) continue
    const key = `s:${row.line.skuId}`
    selectableKeys.push(key)
    if (unchecked.has(key)) continue
    items.push(row.line)
    totalUnits += row.line.quantity
    if (row.subtotal === null) hasStockConflict = true
    else subtotal += row.subtotal
  }
  return {
    selectableKeys,
    selectedCount: items.length,
    totalUnits,
    items: hasStockConflict ? [] : items,
    subtotal: hasStockConflict ? null : subtotal,
  }
}
