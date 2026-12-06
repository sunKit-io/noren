import { isCheckoutAwaitingPayment, shortRef } from '@misebako/sdk/references'
import type { ResellerBuyerOrdersResponse, ResellerCheckoutRecord, ResellerOrderSummary, ResellerPendingCheckout } from '@misebako/sdk/schemas'

export type StatusFilter = 'all' | 'awaiting' | 'open' | 'DELIVERED' | 'RELEASED' | 'REFUNDED'

export interface OrderHistoryGroup {
  key: string
  orderId?: string
  createdAt: string
  totalMinor: string
  currency: string
  items: ResellerOrderSummary[]
  checkout?: ResellerPendingCheckout | ResellerCheckoutRecord
}

export function awaitingPayment(checkout: ResellerPendingCheckout | ResellerCheckoutRecord) {
  return isCheckoutAwaitingPayment(checkout)
}

export function orderRef(id: string) {
  return shortRef(id)
}

export function orderHistoryGroups(data: ResellerBuyerOrdersResponse, filter: StatusFilter) {
  const items = new Map(data.orders.map(item => [item.id, item]))
  const groups: OrderHistoryGroup[] = []
  for (const order of data.orderGroups ?? []) {
    const children = order.itemIds.flatMap(id => {
      const item = items.get(id)
      if (!item) return []
      items.delete(id)
      return [item]
    })
    if (children.length) groups.push({ ...order, key: `order:${order.id}`, orderId: order.id, items: children })
  }
  for (const item of items.values()) {
    groups.push({ key: `item:${item.id}`, createdAt: item.createdAt, totalMinor: item.totalMinor, currency: item.currency, items: [item] })
  }
  for (const checkout of [...(data.pendingCheckouts ?? []), ...(data.checkoutHistory ?? [])]) {
    groups.push({ key: `checkout:${checkout.id}`, orderId: checkout.orderId, createdAt: checkout.createdAt,
      currency: checkout.currency, totalMinor: checkout.totalMinor, items: [], checkout })
  }
  return groups.filter(group => {
    if (filter === 'all') return true
    if (group.checkout) return awaitingPayment(group.checkout) ? filter === 'awaiting' : filter === 'RELEASED'
    if (filter === 'awaiting') return false
    return group.items.some(item => filter === 'open'
      ? item.status === 'PENDING' || item.status === 'WAITING' || item.refundState === 'REQUESTED'
      : item.status === filter)
  }).sort((left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt) || left.key.localeCompare(right.key))
}
