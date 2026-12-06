import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { ResellerCatalogItem, ResellerQuotedSnapshot } from '@misebako/sdk/schemas'
import { consumeCartCheckout, rememberCartCheckout, subtractPurchasedLines } from '../src/shared/cart-checkout.ts'
import { cartSelection, fixedCartRow } from '../src/shared/cart-selection.ts'
import { itemVariantTitle, stockBadgeState } from '../src/shared/catalog.ts'

const offer: ResellerCatalogItem = {
  skuId: 'studio-pass', productId: null, productName: null, skuTitle: '工作室通行证', optionKey: 'studio-pass',
  variantRank: 0, featured: false, featuredRank: null, categorySlug: null, categoryName: null,
  title: '通行证', description: '', images: [], purchaseMode: 'REDEEM_CODE', pricingMode: 'FIXED',
  retailUnitMinor: '3600', compareAtUnitMinor: null, priceUntil: null, merchantFixedPrice: true,
  priceUnavailable: false, fulfillmentMode: 'REDEEM_CODE', inStock: true, availableCount: 3,
  allowBackorder: false, quoteForm: null,
}
const quote: ResellerQuotedSnapshot = {
  id: 'snapshot', priceRequestId: 'configured', skuId: 'configured-sku', title: 'Configured', quantity: 1,
  unitMinor: '640', total: '640', currency: 'USD', expiresAt: '2026-01-02T00:00:00Z',
  fulfillmentMode: 'DIRECT', cartLabel: null, accountMask: null, eligibilitySummary: null, available: true,
}
const now = Date.parse('2026-01-01T00:00:00Z')
const line = (quantity: number) => ({ skuId: offer.skuId, quantity })

function sessionStorageStub() {
  const entries = new Map<string, string>()
  return {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => { entries.set(key, value) },
    removeItem: (key: string) => { entries.delete(key) },
  }
}

test('a selected shortage has no payable total or checkout payload until the buyer changes the quantity', () => {
  const shortage = fixedCartRow(line(5), offer, now)
  assert.equal(shortage.maxQty, 3)
  assert.equal(shortage.overLimit, true)
  assert.equal(shortage.subtotal, null)
  const blocked = cartSelection([shortage], [quote], new Set(), now)
  assert.equal(blocked.totalUnits, 6)
  assert.equal(blocked.selectedCount, 2)
  assert.equal(blocked.subtotal, null)
  assert.deepEqual(blocked.items, [])
  const adjusted = cartSelection([fixedCartRow(line(3), offer, now)], [quote], new Set(), now)
  assert.equal(adjusted.totalUnits, 4)
  assert.equal(adjusted.subtotal, 11440n)
  assert.deepEqual(adjusted.items, [{ skuId: quote.skuId, priceRequestId: quote.priceRequestId, quantity: 1 }, line(3)])
})

test('an unchecked shortage or a sold-out fixed line does not block the rest of the cart', () => {
  const shortage = fixedCartRow(line(5), offer, now)
  const unchecked = cartSelection([shortage], [quote], new Set([`s:${offer.skuId}`]), now)
  const soldOut = fixedCartRow(line(5), { ...offer, inStock: false, availableCount: 0 }, now)
  assert.equal(soldOut.maxQty, 0)
  assert.equal(soldOut.overLimit, false)
  const excluded = cartSelection([soldOut], [quote], new Set(), now)
  assert.deepEqual(excluded.selectableKeys, [`q:${quote.priceRequestId}`])
  assert.equal(excluded.totalUnits, 1)
  assert.equal(excluded.subtotal, 640n)
  assert.deepEqual(excluded.items, [{ skuId: quote.skuId, priceRequestId: quote.priceRequestId, quantity: 1 }])
  assert.deepEqual(unchecked.items, excluded.items)
  assert.equal(unchecked.subtotal, excluded.subtotal)
  assert.deepEqual(cartSelection([soldOut], [], new Set(), now).items, [])
})

test('backorders keep the whole quantity; stale and expired offers do not enter checkout', () => {
  const backorder = fixedCartRow(line(5), { ...offer, availableCount: 0, inStock: false, allowBackorder: true }, now)
  const stale = fixedCartRow({ skuId: 'stale', quantity: 1 }, { ...offer, priceUnavailable: true }, now)
  const expired = { ...quote, expiresAt: new Date(now).toISOString() }
  const selected = cartSelection([backorder, stale], [expired], new Set(), now)
  assert.equal(backorder.overLimit, false)
  assert.equal(selected.totalUnits, 5)
  assert.equal(selected.subtotal, 18000n)
  assert.deepEqual(selected.items, [line(5)])
})

test('only the matching cart return consumes its snapshot, once, and only subtracts fixed quantities', () => {
  const storage = sessionStorageStub()
  rememberCartCheckout('first', [line(2), { ...line(1), priceRequestId: 'same-sku-quote' }], storage)
  rememberCartCheckout('second', [{ ...line(1), priceRequestId: 'configured-only' }], storage)
  assert.equal(consumeCartCheckout(null, storage), null)
  assert.equal(consumeCartCheckout('unrelated', storage), null)
  assert.deepEqual(consumeCartCheckout('second', storage), [])
  const purchased = consumeCartCheckout('first', storage)
  assert.deepEqual(purchased, [line(2)])
  const other = { skuId: 'unselected', quantity: 4 }
  assert.deepEqual(subtractPurchasedLines([line(5), other], purchased!), [line(3), other])
  assert.deepEqual(subtractPurchasedLines([line(1), other], purchased!), [other])
  assert.equal(consumeCartCheckout('first', storage), null)
})

test('legacy SKU-only markers and corrupt storage never remove a shopping cart line', () => {
  const storage = sessionStorageStub()
  storage.setItem('noren:pending-checkout-skus', JSON.stringify([offer.skuId]))
  assert.equal(consumeCartCheckout(null, storage), null)
  assert.equal(storage.getItem('noren:pending-checkout-skus'), null)
  storage.setItem('noren:cart-checkout:bad', '{')
  assert.equal(consumeCartCheckout('bad', storage), null)
})

test('stock labels distinguish manual delivery from counted stock, backorder, unavailable and stale prices', () => {
  const manual = { ...offer, fulfillmentMode: 'MANUAL' as const, availableCount: null }
  assert.equal(stockBadgeState(manual, now), 'manual')
  assert.equal(stockBadgeState({ ...manual, inStock: false }, now), 'outOfStock')
  assert.equal(stockBadgeState({ ...manual, priceUnavailable: true }, now), 'stalePriceLabel')
  assert.deepEqual(stockBadgeState(offer, now), { remaining: 3 })
  assert.equal(stockBadgeState({ ...offer, availableCount: 0, inStock: false, allowBackorder: true }, now), 'backorder')
})

test('variant labels use translated SKU or display titles, never the grouping key', () => {
  assert.equal(itemVariantTitle(offer), '工作室通行证')
  assert.equal(itemVariantTitle({ ...offer, skuTitle: null }), '通行证')
  assert.equal(itemVariantTitle({ ...offer, skuTitle: ' ' }), '通行证')
})
