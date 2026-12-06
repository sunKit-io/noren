'use client'

import Link from 'next/link'
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ActionIcon, Badge, Group, Indicator, Text } from '@mantine/core'
import type { ResellerLocale, ResellerQuotedSnapshot } from '@misebako/sdk/schemas'
import { ShoppingCart } from 'lucide-react'
import { useNorenMessages } from '@/i18n/context'
import {
  CART_MAX_ITEMS,
  CART_MAX_QTY,
  CART_STORAGE_KEY,
  type CartLine,
} from '@/shared/cart-codec'
import { CartEventStore, LocalStorageCartAdapter } from '@/shared/cart-store'
import { savePromo } from '@/shared/promo-storage'

interface ConfiguredCartResponse {
  readonly items?: ResellerQuotedSnapshot[]
  readonly code?: string
}

function isConfiguredCartResponse(value: unknown): value is ConfiguredCartResponse {
  if (typeof value !== 'object' || value === null) return false
  if ('items' in value && value.items !== undefined && !Array.isArray(value.items)) return false
  if ('code' in value && value.code !== undefined && typeof value.code !== 'string') return false
  return true
}

async function readConfiguredCartResponse(res: Response): Promise<ConfiguredCartResponse | null> {
  const raw: unknown = await res.json().catch(() => null)
  return isConfiguredCartResponse(raw) ? raw : null
}

interface CartContextValue {
  lines: CartLine[]
  configuredItems: ResellerQuotedSnapshot[]
  hydrated: boolean
  totalCount: number
  countFor: (skuId: string) => number
  add: (skuId: string, quantity: number, maxPerItem?: number) => { added: number; reason?: 'full' | 'limit' }
  setQuantity: (skuId: string, quantity: number, maxPerItem?: number) => void
  remove: (skuId: string) => void
  subtractPurchased: (purchased: CartLine[]) => void
  clear: () => void
  refreshConfigured: () => Promise<void>
  addConfigured: (priceRequestId: string, replacePriceRequestId?: string) => Promise<{ ok: boolean; code?: string }>
  removeConfigured: (priceRequestId: string) => Promise<{ ok: boolean; code?: string }>
}

const CartContext = createContext<CartContextValue | null>(null)

export function CartProvider({
  initialCart = [],
  hasQuoteSession = true,
  children,
}: {
  initialCart?: CartLine[]
  hasQuoteSession?: boolean
  children: ReactNode
}) {
  const [store] = useState(() => new CartEventStore(new LocalStorageCartAdapter(), initialCart))
  const [lines, setLines] = useState<CartLine[]>(() => store.getLines())
  const [configuredItems, setConfiguredItems] = useState<ResellerQuotedSnapshot[]>([])
  const [hydrated, setHydrated] = useState(false)
  const hasQuoteSessionRef = useRef(hasQuoteSession)

  const refreshConfigured = useCallback(async () => {
    try {
      const res = await fetch('/api/cart/configured', { method: 'GET', cache: 'no-store' })
      if (!res.ok) return
      const payload = await readConfiguredCartResponse(res)
      if (payload?.items) {
        hasQuoteSessionRef.current = hasQuoteSessionRef.current || payload.items.length > 0
        setConfiguredItems(payload.items)
      }
    } catch {
      // Non-fatal network error
    }
  }, [])

  useEffect(() => {
    if (hasQuoteSession && !hasQuoteSessionRef.current) {
      hasQuoteSessionRef.current = true
      void refreshConfigured()
    }
  }, [hasQuoteSession, refreshConfigured])

  useEffect(() => {
    const unsubscribe = store.on('cart:changed', ({ lines: nextLines }) => {
      setLines(nextLines)
    })
    store.syncFromStorage()
    setHydrated(true)
    const promoParam = new URLSearchParams(window.location.search).get('promo')
    if (promoParam) {
      savePromo(promoParam)
    }
    if (hasQuoteSessionRef.current) {
      void refreshConfigured()
    }

    const onStorage = (event: StorageEvent) => {
      if (event.key === CART_STORAGE_KEY || event.key === null) {
        store.syncFromStorage()
      }
    }
    const onFocus = () => {
      store.syncFromStorage()
      if (hasQuoteSessionRef.current && (typeof document === 'undefined' || !document.hidden)) {
        void refreshConfigured()
      }
    }
    window.addEventListener('storage', onStorage)
    window.addEventListener('focus', onFocus)
    return () => {
      unsubscribe()
      window.removeEventListener('storage', onStorage)
      window.removeEventListener('focus', onFocus)
    }
  }, [store, refreshConfigured])

  const add = useCallback((skuId: string, quantity: number, maxPerItem = CART_MAX_QTY) => {
    return store.add(skuId, quantity, maxPerItem, configuredItems.length)
  }, [store, configuredItems.length])

  const setQuantity = useCallback((skuId: string, quantity: number, maxPerItem = CART_MAX_QTY) => {
    store.setQuantity(skuId, quantity, maxPerItem, configuredItems.length)
  }, [store, configuredItems.length])

  const remove = useCallback((skuId: string) => {
    store.remove(skuId)
  }, [store])

  const subtractPurchased = useCallback((purchased: CartLine[]) => {
    store.subtractPurchased(purchased)
  }, [store])

  const clear = useCallback(() => {
    store.clear()
  }, [store])

  const mutateConfiguredCart = useCallback(async (body: {
    priceRequestId: string
    save: boolean
    replacePriceRequestId?: string
  }) => {
    try {
      const res = await fetch('/api/cart/configured', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const payload = await readConfiguredCartResponse(res)
      if (!res.ok) {
        return { ok: false, code: payload?.code }
      }
      if (payload?.items) {
        hasQuoteSessionRef.current = true
        setConfiguredItems(payload.items)
      }
      return { ok: true }
    } catch {
      return { ok: false, code: 'upstream_unreachable' }
    }
  }, [])

  const addConfigured = useCallback(async (priceRequestId: string, replacePriceRequestId?: string) => {
    const currentFixed = store.readLatestLines()
    if (
      !configuredItems.some(ci => ci.priceRequestId === priceRequestId || ci.priceRequestId === replacePriceRequestId)
      && currentFixed.length + configuredItems.length >= CART_MAX_ITEMS
    ) {
      return { ok: false, code: 'cart_full' }
    }
    return mutateConfiguredCart({
      priceRequestId,
      save: true,
      ...(replacePriceRequestId ? { replacePriceRequestId } : {}),
    })
  }, [store, configuredItems, mutateConfiguredCart])

  const removeConfigured = useCallback(async (priceRequestId: string) => {
    return mutateConfiguredCart({ priceRequestId, save: false })
  }, [mutateConfiguredCart])

  const countFor = useCallback((skuId: string) => {
    const fixedCount = lines.find(line => line.skuId === skuId)?.quantity ?? 0
    const confCount = configuredItems.filter(ci => ci.skuId === skuId).length
    return fixedCount + confCount
  }, [lines, configuredItems])

  const totalCount = useMemo(
    () => lines.reduce((sum, line) => sum + line.quantity, 0) + configuredItems.length,
    [lines, configuredItems.length],
  )

  const value = useMemo<CartContextValue>(() => ({
    lines,
    configuredItems,
    hydrated,
    totalCount,
    countFor,
    add,
    setQuantity,
    remove,
    subtractPurchased,
    clear,
    refreshConfigured,
    addConfigured,
    removeConfigured,
  }), [
    lines,
    configuredItems,
    hydrated,
    totalCount,
    countFor,
    add,
    setQuantity,
    remove,
    subtractPurchased,
    clear,
    refreshConfigured,
    addConfigured,
    removeConfigured,
  ])

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>
}

export function useCart(): CartContextValue {
  const ctx = useContext(CartContext)
  if (!ctx) {
    return {
      lines: [],
      configuredItems: [],
      hydrated: true,
      totalCount: 0,
      countFor: () => 0,
      add: () => ({ added: 0 }),
      setQuantity: () => undefined,
      remove: () => undefined,
      subtractPurchased: () => undefined,
      clear: () => undefined,
      refreshConfigured: async () => undefined,
      addConfigured: async () => ({ ok: false }),
      removeConfigured: async () => ({ ok: false }),
    }
  }
  return ctx
}

export function CartLink({ active = false }: { locale?: ResellerLocale; active?: boolean }) {
  const { totalCount } = useCart()
  const label = useNorenMessages().nav.cart
  return (
    <Indicator
      label={totalCount}
      size={16}
      disabled={totalCount <= 0}
      offset={3}
      inline
    >
      <ActionIcon
        component={Link}
        href="/cart"
        prefetch={false}
        variant={active ? 'light' : 'subtle'}
        color="gray"
        size="input-sm"
        aria-current={active ? 'page' : undefined}
        aria-label={totalCount > 0 ? `${label} (${totalCount})` : label}
      >
        <ShoppingCart size={20} aria-hidden="true" />
      </ActionIcon>
    </Indicator>
  )
}

export function CartItemBadge({ skuId }: { locale?: ResellerLocale; skuId: string }) {
  const { countFor } = useCart()
  const msgs = useNorenMessages()
  const count = countFor(skuId)
  if (count <= 0) return null
  return (
    <Group gap={6}>
      <Badge variant="light" size="sm">
        {msgs.product.inCart(count)}
      </Badge>
      <Text component={Link} href="/cart" size="xs" td="underline">
        {msgs.cart.viewCart}
      </Text>
    </Group>
  )
}
