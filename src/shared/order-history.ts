import { isCheckoutAwaitingPayment, shortRef } from '@misebako/sdk/references'
import { resellerOrderTabSchema, type ResellerBuyerOrdersResponse, type ResellerCheckoutRecord, type ResellerOrderSummary, type ResellerOrderTab, type ResellerPendingCheckout } from '@misebako/sdk/schemas'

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

/** One page of orders from the API, one group per order, newest first. The API already filtered it by tab. */
export function orderHistoryGroups(data: ResellerBuyerOrdersResponse) {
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
  return groups.sort((left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt) || left.key.localeCompare(right.key))
}

export interface OrdersQuery {
  tab: ResellerOrderTab
  page: number
  /** An order or item id from the link on an order's page: opens the page that holds it, with it expanded. */
  orderId?: string
  /** What the buyer searched for: an order, item or payment number, or a product name. */
  q?: string
}

/** The longest search text My Orders sends; anything longer is cut. */
export const orderSearchMax = 100

/** Search text from `?q=`: trimmed, printable and at most 100 characters, or undefined. */
export function orderSearchText(raw: string | null | undefined) {
  const q = raw?.trim().slice(0, orderSearchMax).trim()
  return q && !/\p{Cc}/u.test(q) ? q : undefined
}

/** My Orders state from the address, as misebako's: `?q=…&status=OPEN&page=2`, or `?orderId=…` without a search. */
export function ordersQuery(params: { status?: string | null; page?: string | null; orderId?: string | null; q?: string | null }): OrdersQuery {
  const page = params.page && /^[1-9]\d{0,8}$/.test(params.page) ? Number(params.page) : 1
  const tab = resellerOrderTabSchema.catch('ALL').parse(params.status ?? 'ALL')
  const q = orderSearchText(params.q)
  // A search opens a whole id itself, so a linked order only goes without one.
  const orderId = q ? undefined : params.orderId?.trim().toLowerCase()
  return { tab, page, ...(q && { q }), ...(orderId && /^[0-9a-f-]{36}$/.test(orderId) && { orderId }) }
}

export function ordersHref(tab: ResellerOrderTab, page = 1, orderId?: string, q?: string) {
  const params = new URLSearchParams()
  if (q) params.set('q', q)
  if (tab !== 'ALL') params.set('status', tab)
  if (page > 1) params.set('page', String(page))
  if (orderId && !q) params.set('orderId', orderId)
  return params.size ? `/orders?${params}` : '/orders'
}
