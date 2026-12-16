import assert from 'node:assert/strict'
import test from 'node:test'
import type { ResellerBuyerOrdersResponse, ResellerOrderSummary, ResellerPendingCheckout } from '@misebako/sdk/schemas'
import { orderHistoryGroups, orderRef } from '../src/shared/order-history.ts'

const createdAt = '2026-01-03T00:00:00.000Z'
const reference = '2468acdf-4101-4cca-8787-acde00000000'
const delivered: ResellerOrderSummary = {
  id: '00000000-0000-4000-8000-000000000001', skuId: 'code', title: 'Code', quantity: 1, totalMinor: '300',
  currency: 'USD', createdAt, status: 'DELIVERED', fulfillmentMode: 'REDEEM_CODE', refundState: 'NONE', hasDelivery: true,
  policy: 'REFUND', cancelRequested: false, external: false, cartLabel: null, accountMask: null, needsInput: null,
  deadline: null, reason: null, promoCode: null, originalTotalMinor: null, discountMinor: null, partialRefundedMinor: '0', partialRefundCount: 0,
}
const processing: ResellerOrderSummary = { ...delivered, id: '00000000-0000-4000-8000-000000000002', skuId: 'manual', title: 'Setup',
  status: 'PENDING', hasDelivery: false, fulfillmentMode: 'MANUAL', totalMinor: '500' }
const history: ResellerBuyerOrdersResponse = { orders: [delivered, processing], currency: 'USD', email: 'buyer@example.com', walletAvailableMinor: null }
const pending: ResellerPendingCheckout = { id: '00000000-0000-4000-8000-000000000003', state: 'OPEN', currency: 'USD', createdAt,
  totalMinor: '200', items: [{ title: 'Pass', quantity: 1 }], checkoutUrl: 'https://store.example/checkout' }

test('an order keeps its items in server order and the full order total', () => {
  const grouped = { ...history, orderGroups: [{ id: reference, createdAt, currency: 'USD', totalMinor: '800', itemIds: [processing.id, delivered.id] }] }
  assert.equal(orderRef(reference), '2468ACDF')
  const groups = orderHistoryGroups(grouped)
  assert.equal(groups.length, 1)
  assert.equal(groups[0].orderId, reference)
  assert.equal(groups[0].totalMinor, '800')
  assert.deepEqual(groups[0].items.map(item => item.id), [processing.id, delivered.id])
})

test('legacy items and unpaid intents never display their IDs as order numbers', () => {
  const groups = orderHistoryGroups({ ...history, pendingCheckouts: [pending] })
  assert.equal(groups.length, 3)
  assert.ok(groups.every(group => !group.orderId))
  const awaiting = orderHistoryGroups({ ...history, orders: [], pendingCheckouts: [{ ...pending, orderId: reference, state: 'AWAITING_PAYMENT' }] })
  assert.equal(awaiting.length, 1)
  assert.equal(awaiting[0].orderId, reference)
  assert.deepEqual(awaiting[0].checkout, { ...pending, orderId: reference, state: 'AWAITING_PAYMENT' })
})

test('a checkout keeps its card key and order number from awaiting to closed', () => {
  const { checkoutUrl, ...summary } = pending
  const closed = { ...summary, state: 'EXPIRED' as const, orderId: reference }
  const awaiting = { ...summary, state: 'AWAITING_PAYMENT' as const, orderId: reference, checkoutUrl }
  const before = orderHistoryGroups({ ...history, orders: [], pendingCheckouts: [awaiting] })[0]
  for (const state of ['AWAITING_PAYMENT', 'EXPIRED', 'CANCELLED', 'FALLBACK_WALLET'] as const) {
    const after = orderHistoryGroups({ ...history, orders: [], checkoutHistory: [{ ...closed, state }] })
    assert.equal(after.length, 1)
    assert.equal(after[0].key, before.key)
    assert.equal(after[0].orderId, before.orderId)
    assert.equal(after[0].checkout?.state, state)
    assert.ok(after[0].checkout && !('checkoutUrl' in after[0].checkout))
  }
})
