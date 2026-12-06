/** Minimal structural KV interface compatible with Cloudflare `KVNamespace` and test stubs. */
export interface KvNamespaceLike {
  get<ExpectedValue = unknown>(key: string, type: 'json'): Promise<ExpectedValue | null>
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>
  delete(key: string): Promise<void>
}

/** Uniform cache store contract shared across memory and edge KV tiers. */
export interface EdgeCacheStore<T> {
  get(key: string): Promise<T | null>
  set(key: string, value: T, ttlSeconds?: number): Promise<void>
  delete(key: string): Promise<void>
  clear?(): Promise<void>
}

export interface MemoryCacheStoreOptions {
  readonly now?: () => number
  readonly maxEntries?: number
}

interface MemoryEntry<T> {
  readonly value: T
  readonly expiresAt: number | null
}

/** Isolate-local L1 in-memory cache store with optional per-entry TTL support and bounded LRU eviction. */
export class MemoryCacheStore<T> implements EdgeCacheStore<T> {
  private readonly entries = new Map<string, MemoryEntry<T>>()
  private readonly now: () => number
  private readonly maxEntries: number | null

  constructor(options: MemoryCacheStoreOptions = {}) {
    this.now = options.now ?? Date.now
    this.maxEntries = options.maxEntries !== undefined && options.maxEntries > 0 ? options.maxEntries : null
  }

  get size(): number {
    return this.entries.size
  }

  async get(key: string): Promise<T | null> {
    const entry = this.entries.get(key)
    if (!entry) return null
    if (entry.expiresAt !== null && this.now() >= entry.expiresAt) {
      this.entries.delete(key)
      return null
    }
    if (this.maxEntries !== null) {
      this.entries.delete(key)
      this.entries.set(key, entry)
    }
    return entry.value
  }

  async set(key: string, value: T, ttlSeconds?: number): Promise<void> {
    const expiresAt = ttlSeconds !== undefined ? this.now() + ttlSeconds * 1000 : null
    if (this.entries.has(key)) {
      this.entries.delete(key)
    } else if (this.maxEntries !== null) {
      while (this.entries.size >= this.maxEntries) {
        const oldestKey = this.entries.keys().next().value
        if (oldestKey === undefined) break
        this.entries.delete(oldestKey)
      }
    }
    this.entries.set(key, { value, expiresAt })
  }

  async delete(key: string): Promise<void> {
    this.entries.delete(key)
  }

  async clear(): Promise<void> {
    this.entries.clear()
  }
}

export interface CloudflareKvCacheStoreOptions<T> {
  readonly prefix?: string
  readonly validate?: (value: unknown) => value is T
}

/** Cloudflare Workers KV L2 store that swallows non-fatal KV errors and validates parsed payloads. */
export class CloudflareKvCacheStore<T> implements EdgeCacheStore<T> {
  private readonly kv: KvNamespaceLike
  private readonly prefix: string
  private readonly validate?: (value: unknown) => value is T

  constructor(kv: KvNamespaceLike, options: CloudflareKvCacheStoreOptions<T> = {}) {
    this.kv = kv
    this.prefix = options.prefix ?? ''
    this.validate = options.validate
  }

  private formatKey(key: string): string {
    return `${this.prefix}${key}`
  }

  async get(key: string): Promise<T | null> {
    try {
      const kvKey = this.formatKey(key)
      if (this.validate) {
        const raw = await this.kv.get(kvKey, 'json')
        if (raw === null || raw === undefined) return null
        return this.validate(raw) ? raw : null
      }
      const raw = await this.kv.get<T>(kvKey, 'json')
      return raw ?? null
    } catch {
      return null
    }
  }

  async set(key: string, value: T, ttlSeconds?: number): Promise<void> {
    try {
      const options = ttlSeconds !== undefined ? { expirationTtl: ttlSeconds } : undefined
      await this.kv.put(this.formatKey(key), JSON.stringify(value), options)
    } catch {
      // Non-fatal KV write error
    }
  }

  async delete(key: string): Promise<void> {
    try {
      await this.kv.delete(this.formatKey(key))
    } catch {
      // Non-fatal KV delete error
    }
  }
}

export interface L1CacheMeta {
  readonly cachedAt: number
  readonly stale: boolean
}

/**
 * Check whether an L1 entry stays within its local isolate L1 freshness window
 * without mutating the origin `fetchedAt` timestamp used by L2 freshness/SWR checks.
 */
export function isL1EntryFresh(
  originFetchedAt: number,
  meta: L1CacheMeta | undefined,
  now: number,
  l1FreshMs: number,
  l2FreshMs: number,
): boolean {
  const cachedAt = meta?.cachedAt ?? originFetchedAt
  if (now - cachedAt >= l1FreshMs) return false
  if (meta?.stale) return true
  return now - originFetchedAt < l2FreshMs
}

export type L1Evaluation<TResult> =
  | { readonly status: 'fresh'; readonly result: TResult }
  | { readonly status: 'stale' }

export type L2Evaluation<TRecord, TResult> =
  | { readonly status: 'fresh'; readonly result: TResult; readonly promoteToL1: boolean }
  | { readonly status: 'swr'; readonly result: TResult; readonly promoteToL1: boolean; readonly existing: TRecord }
  | { readonly status: 'miss' }

export type PreconditionCheck<TResult> =
  | { readonly ok: true }
  | { readonly ok: false; readonly result: TResult }

export interface UpstreamFetchOutcome<TRecord, TResult> {
  readonly result: TResult
  readonly recordToPersist?: TRecord
  readonly l2TtlSeconds?: number
}

export interface TieredResourceOptions<TKey, TRecord, TResult> {
  readonly l1?: EdgeCacheStore<TRecord>
  readonly l2?: EdgeCacheStore<TRecord> | null
  readonly resolveL2?: () => EdgeCacheStore<TRecord> | null
  readonly scheduleBackground?: (task: Promise<void>) => void
  readonly now?: () => number
  readonly toL2Key?: (key: TKey) => string
  readonly checkPrecondition?: (key: TKey) => PreconditionCheck<TResult>
  readonly onRecordHit?: (key: TKey, record: TRecord, tier: 'l1' | 'l2') => void
  readonly onRecordPersisted?: (key: TKey, record: TRecord) => Promise<void> | void
}

/**
 * Template-method base for multi-tier edge resources:
 * L1 check -> single-flight `inflightSync` dedup -> L2 read & promotion -> SWR refresh -> upstream write-through.
 */
export abstract class AbstractTieredEdgeResource<TKey extends string, TRecord, TResult> {
  protected readonly l1: EdgeCacheStore<TRecord>
  protected readonly options: TieredResourceOptions<TKey, TRecord, TResult>
  protected readonly now: () => number
  private readonly inflightSync = new Map<TKey, Promise<TResult>>()
  private readonly inflightBg = new Map<TKey, Promise<void>>()
  private readonly l1Meta = new Map<TKey, L1CacheMeta>()

  constructor(options: TieredResourceOptions<TKey, TRecord, TResult> = {}) {
    this.options = options
    this.now = options.now ?? Date.now
    this.l1 = options.l1 ?? new MemoryCacheStore<TRecord>({ now: this.now })
  }

  /** Load a resource through L1, L2 KV, SWR background refresh, and single-flight upstream fetch. */
  load(key: TKey): Promise<TResult> {
    const precondition = this.checkPrecondition(key)
    if (!precondition.ok) {
      return Promise.resolve(precondition.result)
    }

    const pending = this.inflightSync.get(key)
    if (pending) return pending

    const promise = this.executeLoad(key).finally(() => {
      this.inflightSync.delete(key)
    })
    this.inflightSync.set(key, promise)
    return promise
  }

  /** Clear L1 and delete all matching L2 keys tolerating individual KV delete failures. */
  async purgeAll(keys: readonly TKey[]): Promise<void> {
    if (this.l1.clear) {
      await this.l1.clear()
      this.l1Meta.clear()
    } else {
      await Promise.allSettled(keys.map(key => {
        this.l1Meta.delete(key)
        return this.l1.delete(key)
      }))
    }
    const l2 = this.getL2Store()
    if (!l2) return
    await Promise.allSettled(keys.map(key => l2.delete(this.toL2Key(key))))
  }

  private async setL1Entry(key: TKey, record: TRecord, stale: boolean): Promise<void> {
    this.l1Meta.set(key, { cachedAt: this.now(), stale })
    await this.l1.set(key, record)
  }

  private async executeLoad(key: TKey): Promise<TResult> {
    const l1Record = await this.l1.get(key)
    if (l1Record !== null) {
      const l1Eval = this.evaluateL1(key, l1Record, this.now(), this.l1Meta.get(key))
      if (l1Eval.status === 'fresh') {
        this.onRecordHit(key, l1Record, 'l1')
        return l1Eval.result
      }
    } else {
      this.l1Meta.delete(key)
    }

    const l2 = this.getL2Store()
    const l2Record = l2 ? await l2.get(this.toL2Key(key)) : null
    if (l2Record !== null) {
      const l2Eval = this.evaluateL2(key, l2Record, this.now())
      switch (l2Eval.status) {
        case 'fresh':
          if (l2Eval.promoteToL1) {
            await this.setL1Entry(key, l2Record, false)
          }
          this.onRecordHit(key, l2Record, 'l2')
          return l2Eval.result
        case 'swr':
          if (l2Eval.promoteToL1) {
            await this.setL1Entry(key, l2Record, true)
          }
          this.onRecordHit(key, l2Record, 'l2')
          this.scheduleBackgroundRefresh(key, l2Eval.existing)
          return l2Eval.result
        case 'miss':
          break
      }
    }

    return this.fetchAndWriteThrough(key, l1Record)
  }

  private async fetchAndWriteThrough(key: TKey, existing: TRecord | null): Promise<TResult> {
    const outcome = await this.fetchUpstream(key, existing)
    if (outcome.recordToPersist !== undefined) {
      const record = outcome.recordToPersist
      await Promise.all([
        this.writeThrough(key, record, outcome.l2TtlSeconds),
        this.onRecordPersisted(key, record),
      ])
    }
    return outcome.result
  }

  protected async writeThrough(key: TKey, record: TRecord, l2TtlSeconds?: number): Promise<void> {
    await this.setL1Entry(key, record, false)
    const l2 = this.getL2Store()
    if (l2) {
      await l2.set(this.toL2Key(key), record, l2TtlSeconds)
    }
  }

  protected scheduleBackgroundRefresh(key: TKey, existing: TRecord | null): void {
    if (this.inflightBg.has(key)) return
    const task = this.fetchAndWriteThrough(key, existing)
      .then(() => undefined)
      .catch(() => undefined)
      .finally(() => {
        this.inflightBg.delete(key)
      })
    this.inflightBg.set(key, task)
    this.scheduleBackground(task)
  }

  protected checkPrecondition(key: TKey): PreconditionCheck<TResult> {
    return this.options.checkPrecondition?.(key) ?? { ok: true }
  }

  protected getL2Store(): EdgeCacheStore<TRecord> | null {
    return this.options.resolveL2 ? this.options.resolveL2() : (this.options.l2 ?? null)
  }

  protected toL2Key(key: TKey): string {
    return this.options.toL2Key?.(key) ?? key
  }

  protected onRecordHit(key: TKey, record: TRecord, tier: 'l1' | 'l2'): void {
    this.options.onRecordHit?.(key, record, tier)
  }

  protected onRecordPersisted(key: TKey, record: TRecord): Promise<void> | void {
    return this.options.onRecordPersisted?.(key, record)
  }

  protected scheduleBackground(task: Promise<void>): void {
    if (this.options.scheduleBackground) {
      this.options.scheduleBackground(task)
      return
    }
    void task.catch(() => undefined)
  }

  protected abstract evaluateL1(key: TKey, record: TRecord, now: number, meta?: L1CacheMeta): L1Evaluation<TResult>
  protected abstract evaluateL2(key: TKey, record: TRecord, now: number): L2Evaluation<TRecord, TResult>
  protected abstract fetchUpstream(
    key: TKey,
    existing: TRecord | null,
  ): Promise<UpstreamFetchOutcome<TRecord, TResult>>
}
