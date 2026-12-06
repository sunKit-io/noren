import type { ResellerCheckoutLineInput } from '@misebako/sdk/schemas'
import { normalizeCartLines, type CartLine } from './cart-codec.ts'

const pendingPrefix = 'noren:cart-checkout:'
const legacyKey = 'noren:pending-checkout-skus'
type CheckoutStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

export function rememberCartCheckout(id: string, items: ResellerCheckoutLineInput[], storage?: CheckoutStorage) {
  try {
    const store = storage ?? window.sessionStorage
    store.removeItem(legacyKey)
    const fixed = normalizeCartLines(items.filter(item => !item.priceRequestId))
    store.setItem(pendingPrefix + id, JSON.stringify(fixed))
  } catch {
    return
  }
}

export function consumeCartCheckout(id: string | null, storage?: CheckoutStorage): CartLine[] | null {
  try {
    const store = storage ?? window.sessionStorage
    store.removeItem(legacyKey)
    if (!id) return null
    const raw = store.getItem(pendingPrefix + id)
    if (!raw) return null
    store.removeItem(pendingPrefix + id)
    return normalizeCartLines(JSON.parse(raw))
  } catch {
    return null
  }
}

export function subtractPurchasedLines(lines: CartLine[], purchased: CartLine[]) {
  const amounts = new Map(purchased.map(line => [line.skuId, line.quantity]))
  return lines.flatMap(line => {
    const quantity = line.quantity - (amounts.get(line.skuId) ?? 0)
    return quantity > 0 ? [{ ...line, quantity }] : []
  })
}
