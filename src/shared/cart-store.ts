import { subtractPurchasedLines } from './cart-checkout.ts'
import {
  CART_MAX_ITEMS,
  CART_MAX_QTY,
  CART_STORAGE_KEY,
  mergeCartLines,
  normalizeCartLines,
  parseLocalCart,
  serializeLocalCart,
  type CartLine,
} from './cart-codec.ts'

export type CartStorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

/** Persistence adapter contract for fixed-SKU cart lines. */
export interface ICartStorageAdapter {
  read(): CartLine[]
  write(lines: readonly CartLine[]): void
}

export interface LocalStorageCartAdapterOptions {
  readonly storageKey?: string
  readonly storage?: CartStorageLike
}

/** Browser `localStorage` adapter with SSR and storage-error safety. */
export class LocalStorageCartAdapter implements ICartStorageAdapter {
  private readonly storageKey: string
  private readonly storageOverride?: CartStorageLike

  constructor(options: LocalStorageCartAdapterOptions = {}) {
    this.storageKey = options.storageKey ?? CART_STORAGE_KEY
    this.storageOverride = options.storage
  }

  private resolveStorage(): CartStorageLike | null {
    if (this.storageOverride) return this.storageOverride
    if (typeof window === 'undefined') return null
    return window.localStorage
  }

  read(): CartLine[] {
    try {
      const storage = this.resolveStorage()
      if (!storage) return []
      return parseLocalCart(storage.getItem(this.storageKey))
    } catch {
      return []
    }
  }

  write(lines: readonly CartLine[]): void {
    try {
      const storage = this.resolveStorage()
      if (!storage) return
      const normalized = normalizeCartLines(lines)
      if (normalized.length > 0) {
        storage.setItem(this.storageKey, serializeLocalCart(normalized))
      } else {
        storage.removeItem(this.storageKey)
      }
    } catch {
      // Ignore storage quota or privacy mode errors
    }
  }
}

/** In-memory cart adapter for deterministic unit tests and isolated contexts. */
export class MemoryCartAdapter implements ICartStorageAdapter {
  private lines: CartLine[]

  constructor(initialLines: readonly CartLine[] = []) {
    this.lines = normalizeCartLines(initialLines)
  }

  read(): CartLine[] {
    return this.lines.map(line => ({ ...line }))
  }

  write(lines: readonly CartLine[]): void {
    this.lines = normalizeCartLines(lines)
  }
}

export interface CartStoreEventMap {
  'cart:changed': { readonly lines: CartLine[] }
  'cart:added': { readonly skuId: string; readonly added: number; readonly lines: CartLine[] }
  'cart:removed': { readonly skuId: string; readonly lines: CartLine[] }
  'cart:cleared': { readonly lines: CartLine[] }
  'cart:synced': { readonly lines: CartLine[] }
}

export type CartStoreEventName = keyof CartStoreEventMap
export type CartStoreListener<K extends CartStoreEventName> = (payload: CartStoreEventMap[K]) => void
export type CartStoreUnsubscribe = () => void

class EventChannel<TPayload> {
  private readonly subscribers = new Set<(payload: TPayload) => void>()

  subscribe(listener: (payload: TPayload) => void): CartStoreUnsubscribe {
    this.subscribers.add(listener)
    return () => {
      this.subscribers.delete(listener)
    }
  }

  publish(payload: TPayload): void {
    for (const listener of [...this.subscribers]) {
      listener(payload)
    }
  }
}

type CartChannelRegistry = {
  readonly [K in CartStoreEventName]: EventChannel<CartStoreEventMap[K]>
}

/** Event-driven fixed-SKU cart store backed by an injectable `ICartStorageAdapter`. */
export class CartEventStore {
  private readonly adapter: ICartStorageAdapter
  private lines: CartLine[]
  private readonly channels: CartChannelRegistry = {
    'cart:changed': new EventChannel(),
    'cart:added': new EventChannel(),
    'cart:removed': new EventChannel(),
    'cart:cleared': new EventChannel(),
    'cart:synced': new EventChannel(),
  }

  constructor(adapter: ICartStorageAdapter, initialLines?: readonly CartLine[]) {
    this.adapter = adapter
    this.lines = initialLines !== undefined
      ? normalizeCartLines(initialLines)
      : this.safeReadAdapter([])
  }

  on<K extends CartStoreEventName>(event: K, listener: CartStoreListener<K>): CartStoreUnsubscribe {
    const channel: EventChannel<CartStoreEventMap[K]> = this.channels[event]
    return channel.subscribe(listener)
  }

  emit<K extends CartStoreEventName>(event: K, payload: CartStoreEventMap[K]): void {
    const channel: EventChannel<CartStoreEventMap[K]> = this.channels[event]
    channel.publish(payload)
  }

  getLines(): CartLine[] {
    return this.lines.map(line => ({ ...line }))
  }

  readLatestLines(): CartLine[] {
    return this.safeReadAdapter(this.lines)
  }

  syncFromStorage(): CartLine[] {
    this.lines = this.safeReadAdapter(this.lines)
    const snapshot = this.getLines()
    this.emit('cart:synced', { lines: snapshot })
    this.emit('cart:changed', { lines: snapshot })
    return snapshot
  }

  add(
    skuId: string,
    quantity: number,
    maxPerItem: number = CART_MAX_QTY,
    configuredCount: number = 0,
  ): { added: number; reason?: 'full' | 'limit' } {
    const base = this.readLatestLines()
    const res = mergeCartLines(base, skuId, quantity, maxPerItem, configuredCount)
    if (res.added > 0) {
      this.commit(res.lines)
      this.emit('cart:added', { skuId, added: res.added, lines: this.getLines() })
    }
    return { added: res.added, reason: res.reason }
  }

  setQuantity(
    skuId: string,
    quantity: number,
    maxPerItem: number = CART_MAX_QTY,
    configuredCount: number = 0,
  ): void {
    const cap = Math.max(1, Math.min(CART_MAX_QTY, maxPerItem))
    const clamped = Math.max(1, Math.min(cap, Math.trunc(quantity)))
    const base = this.readLatestLines()
    const next = base.some(line => line.skuId === skuId)
      ? base.map(line => (line.skuId === skuId ? { skuId, quantity: clamped } : line))
      : base.length + configuredCount < CART_MAX_ITEMS
        ? [...base, { skuId, quantity: clamped }]
        : base
    this.commit(next)
  }

  remove(skuId: string): void {
    const base = this.readLatestLines()
    const next = base.filter(line => line.skuId !== skuId)
    this.commit(next)
    if (next.length !== base.length) {
      this.emit('cart:removed', { skuId, lines: this.getLines() })
    }
  }

  subtractPurchased(purchased: readonly CartLine[]): void {
    if (!purchased.length) return
    const base = this.readLatestLines()
    this.commit(subtractPurchasedLines(base, [...purchased]))
  }

  clear(): void {
    this.commit([])
    this.emit('cart:cleared', { lines: [] })
  }

  private commit(next: readonly CartLine[]): void {
    const normalized = normalizeCartLines(next)
    this.lines = normalized
    try {
      this.adapter.write(normalized.map(line => ({ ...line })))
    } catch {
      // Ignore storage quota or privacy mode errors
    }
    this.emit('cart:changed', { lines: this.getLines() })
  }

  private safeReadAdapter(fallback: readonly CartLine[]): CartLine[] {
    try {
      return normalizeCartLines(this.adapter.read())
    } catch {
      return fallback.map(line => ({ ...line }))
    }
  }
}
