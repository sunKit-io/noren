import { cache } from 'react'
import { ResellerClientError } from '@misebako/sdk/client'
import {
  resellerLocales,
  type ResellerCatalogResponse,
  type ResellerHelpDetailResponse,
  type ResellerHelpListResponse,
  type ResellerLocale,
} from '@misebako/sdk/schemas'
import {
  AbstractTieredEdgeResource,
  CloudflareKvCacheStore,
  MemoryCacheStore,
  isL1EntryFresh,
  type EdgeCacheStore,
  type L1CacheMeta,
  type L1Evaluation,
  type L2Evaluation,
  type PreconditionCheck,
  type UpstreamFetchOutcome,
} from './cache-engine.ts'
import { getNorenEnv, getResellerClient, safeWaitUntil } from './env'

export type CatalogLoadResult =
  | { state: 'ok'; catalog: ResellerCatalogResponse; stale: boolean }
  | { state: 'unavailable'; reason: 'suspended' | 'disabled' | 'unconfigured' | 'error'; message?: string }

interface CachedOkRecord {
  kind: 'ok'
  catalog: ResellerCatalogResponse
  etag: string | null
  webhookKey: string | null
  fetchedAt: number
}

interface CachedUnavailableRecord {
  kind: 'unavailable'
  reason: 'suspended' | 'disabled'
  message?: string
  fetchedAt: number
}

type CatalogCacheRecord = CachedOkRecord | CachedUnavailableRecord

interface HelpListCacheRecord {
  data: ResellerHelpListResponse
  fetchedAt: number
}

const L1_FRESH_MS = 10_000
const L1_UNAVAILABLE_MS = 15_000
const L2_FRESH_MS = 5 * 60_000
const L2_KV_TTL_SECONDS = 24 * 60 * 60
const L2_UNAVAILABLE_TTL_SECONDS = 60
const CATALOG_KV_PREFIX = 'noren:catalog:v1:'
const WEBHOOK_KEY_KV = 'noren:webhook-key:v1'
const WEBHOOK_KEY_TTL_SECONDS = 7 * 24 * 60 * 60

const HELP_KV_PREFIX = 'noren:help:v1:'
const HELP_ARTICLE_KV_PREFIX = 'noren:help-article:v1:'
const HELP_ARTICLE_L1_MAX_ENTRIES = 200
const HELP_KV_TTL_SECONDS = 60 * 60
const HELP_SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

interface HelpArticleCacheRecord {
  data: ResellerHelpDetailResponse
  fetchedAt: number
}

function isCatalogCacheRecord(raw: unknown): raw is CatalogCacheRecord {
  if (typeof raw !== 'object' || raw === null) return false
  if (!('kind' in raw) || !('fetchedAt' in raw) || typeof raw.fetchedAt !== 'number') {
    return false
  }
  if (raw.kind === 'ok') {
    return 'catalog' in raw && typeof raw.catalog === 'object' && raw.catalog !== null
  }
  if (raw.kind === 'unavailable') {
    return 'reason' in raw && (raw.reason === 'suspended' || raw.reason === 'disabled')
  }
  return false
}

function isHelpListCacheRecord(raw: unknown): raw is HelpListCacheRecord {
  if (typeof raw !== 'object' || raw === null) return false
  return (
    'data' in raw
    && typeof raw.data === 'object'
    && raw.data !== null
    && 'fetchedAt' in raw
    && typeof raw.fetchedAt === 'number'
  )
}

function isHelpArticleCacheRecord(raw: unknown): raw is HelpArticleCacheRecord {
  if (typeof raw !== 'object' || raw === null) return false
  return (
    'data' in raw
    && typeof raw.data === 'object'
    && raw.data !== null
    && 'article' in raw.data
    && 'fetchedAt' in raw
    && typeof raw.fetchedAt === 'number'
  )
}

function parseHelpArticleKey(key: string): { locale: ResellerLocale; slug: string } | null {
  const sep = key.indexOf(':')
  if (sep <= 0) return null
  const locale = key.slice(0, sep)
  const slug = key.slice(sep + 1)
  if (!(resellerLocales as readonly string[]).includes(locale)) return null
  if (!HELP_SLUG_RE.test(slug)) return null
  return { locale: locale as ResellerLocale, slug }
}

/** Multi-tier edge cache resource for localized reseller catalogs and synced webhook secrets. */
export class CatalogEdgeResource extends AbstractTieredEdgeResource<
  ResellerLocale,
  CatalogCacheRecord,
  CatalogLoadResult
> {
  private l1WebhookKey: string | null = null
  private cachedKv: KVNamespace | null = null
  private cachedL2: CloudflareKvCacheStore<CatalogCacheRecord> | null = null

  constructor() {
    super({ scheduleBackground: safeWaitUntil })
  }

  protected override checkPrecondition(): PreconditionCheck<CatalogLoadResult> {
    const config = getNorenEnv()
    if (!config.configured) {
      return { ok: false, result: { state: 'unavailable', reason: 'unconfigured' } }
    }
    return { ok: true }
  }

  protected override getL2Store(): EdgeCacheStore<CatalogCacheRecord> | null {
    const { kv } = getNorenEnv()
    if (!kv) return null
    if (this.cachedKv !== kv || !this.cachedL2) {
      this.cachedKv = kv
      this.cachedL2 = new CloudflareKvCacheStore(kv, {
        prefix: CATALOG_KV_PREFIX,
        validate: isCatalogCacheRecord,
      })
    }
    return this.cachedL2
  }

  protected override evaluateL1(
    _key: ResellerLocale,
    record: CatalogCacheRecord,
    now: number,
    meta?: L1CacheMeta,
  ): L1Evaluation<CatalogLoadResult> {
    const cachedAt = meta?.cachedAt ?? record.fetchedAt
    if (record.kind === 'unavailable') {
      if (now - cachedAt < L1_UNAVAILABLE_MS && now - record.fetchedAt < L2_UNAVAILABLE_TTL_SECONDS * 1000) {
        return {
          status: 'fresh',
          result: { state: 'unavailable', reason: record.reason, message: record.message },
        }
      }
      return { status: 'stale' }
    }
    if (!isL1EntryFresh(record.fetchedAt, meta, now, L1_FRESH_MS, L2_FRESH_MS)) {
      return { status: 'stale' }
    }
    return {
      status: 'fresh',
      result: { state: 'ok', catalog: record.catalog, stale: meta?.stale ?? false },
    }
  }

  protected override evaluateL2(
    _key: ResellerLocale,
    record: CatalogCacheRecord,
    now: number,
  ): L2Evaluation<CatalogCacheRecord, CatalogLoadResult> {
    if (record.kind === 'unavailable') {
      if (now - record.fetchedAt < L2_UNAVAILABLE_TTL_SECONDS * 1000) {
        return {
          status: 'fresh',
          result: { state: 'unavailable', reason: record.reason, message: record.message },
          promoteToL1: true,
        }
      }
      return { status: 'miss' }
    }

    if (now - record.fetchedAt < L2_FRESH_MS) {
      return {
        status: 'fresh',
        result: { state: 'ok', catalog: record.catalog, stale: false },
        promoteToL1: true,
      }
    }

    return {
      status: 'swr',
      result: { state: 'ok', catalog: record.catalog, stale: true },
      promoteToL1: true,
      existing: record,
    }
  }

  protected override onRecordHit(_key: ResellerLocale, record: CatalogCacheRecord): void {
    if (record.kind === 'ok' && record.webhookKey) {
      this.l1WebhookKey = record.webhookKey
    }
  }

  protected override async onRecordPersisted(_key: ResellerLocale, record: CatalogCacheRecord): Promise<void> {
    if (record.kind === 'ok' && record.webhookKey) {
      await this.persistWebhookKey(getNorenEnv().kv, record.webhookKey)
    }
  }

  private okOutcome(
    catalog: ResellerCatalogResponse,
    etag: string | null,
    webhookKey: string | null,
    fetchedAt: number,
  ): UpstreamFetchOutcome<CatalogCacheRecord, CatalogLoadResult> {
    const record: CachedOkRecord = {
      kind: 'ok',
      catalog,
      etag,
      webhookKey,
      fetchedAt,
    }
    return {
      result: { state: 'ok', catalog: record.catalog, stale: false },
      recordToPersist: record,
      l2TtlSeconds: L2_KV_TTL_SECONDS,
    }
  }

  private unavailableOutcome(
    reason: 'suspended' | 'disabled',
    message: string | undefined,
    fetchedAt: number,
  ): UpstreamFetchOutcome<CatalogCacheRecord, CatalogLoadResult> {
    const record: CachedUnavailableRecord = {
      kind: 'unavailable',
      reason,
      message,
      fetchedAt,
    }
    return {
      result: { state: 'unavailable', reason, message },
      recordToPersist: record,
      l2TtlSeconds: L2_UNAVAILABLE_TTL_SECONDS,
    }
  }

  protected override async fetchUpstream(
    locale: ResellerLocale,
    existing: CatalogCacheRecord | null,
  ): Promise<UpstreamFetchOutcome<CatalogCacheRecord, CatalogLoadResult>> {
    const existingOk = existing?.kind === 'ok' ? existing : null
    const client = getResellerClient()
    if (!client) {
      return { result: { state: 'unavailable', reason: 'unconfigured' } }
    }
    const now = this.now()

    try {
      const res = await client.fetchCatalog({
        etag: existingOk?.etag ?? undefined,
        locale,
      })

      if (res.status === 'not_modified' && existingOk) {
        return this.okOutcome(
          existingOk.catalog,
          res.etag ?? existingOk.etag,
          res.webhookKey ?? existingOk.webhookKey,
          now,
        )
      }

      if (res.status === 'not_modified') {
        const full = await client.fetchCatalog({ locale })
        if (full.status === 'ok') {
          return this.okOutcome(full.data, full.etag, full.webhookKey, now)
        }
        return { result: { state: 'unavailable', reason: 'disabled' } }
      }

      if (res.status === 'disabled') {
        return this.unavailableOutcome('disabled', res.code, now)
      }

      return this.okOutcome(res.data, res.etag, res.webhookKey, now)
    } catch (err) {
      if (err instanceof ResellerClientError) {
        if (err.code === 'reseller_suspended' || err.status === 403) {
          return this.unavailableOutcome('suspended', err.message, now)
        }
        if (err.code === 'reseller_disabled' || err.status === 503) {
          return this.unavailableOutcome('disabled', err.message, now)
        }
      }

      if (existingOk) {
        return { result: { state: 'ok', catalog: existingOk.catalog, stale: true } }
      }
      return {
        result: {
          state: 'unavailable',
          reason: 'error',
          message: err instanceof Error ? err.message : 'Catalog fetch failed',
        },
      }
    }
  }

  private async persistWebhookKey(kv: KVNamespace | null, webhookKey: string | null): Promise<void> {
    if (!webhookKey) return
    this.l1WebhookKey = webhookKey
    if (!kv) return
    try {
      await kv.put(WEBHOOK_KEY_KV, webhookKey, { expirationTtl: WEBHOOK_KEY_TTL_SECONDS })
    } catch {
      // Non-fatal KV write error
    }
  }

  /** Resolve the webhook HMAC secret from explicit env or the synced `X-Reseller-Webhook-Key`. */
  async getWebhookSecret(): Promise<string | null> {
    const config = getNorenEnv()
    if (config.configured && config.webhookSecret) return config.webhookSecret
    if (this.l1WebhookKey) return this.l1WebhookKey
    if (config.kv) {
      try {
        const stored = await config.kv.get(WEBHOOK_KEY_KV, 'text')
        if (stored && stored.trim().length > 0) {
          this.l1WebhookKey = stored.trim()
          return this.l1WebhookKey
        }
      } catch {
        // Ignore KV read failure
      }
    }
    return null
  }
}

/** Multi-tier edge cache resource for localized help categories and articles. */
export class HelpListEdgeResource extends AbstractTieredEdgeResource<
  ResellerLocale,
  HelpListCacheRecord,
  ResellerHelpListResponse
> {
  private cachedKv: KVNamespace | null = null
  private cachedL2: CloudflareKvCacheStore<HelpListCacheRecord> | null = null

  constructor() {
    super({ scheduleBackground: safeWaitUntil })
  }

  protected override checkPrecondition(): PreconditionCheck<ResellerHelpListResponse> {
    const config = getNorenEnv()
    if (!config.configured) {
      return { ok: false, result: { categories: [], articles: [] } }
    }
    return { ok: true }
  }

  protected override getL2Store(): EdgeCacheStore<HelpListCacheRecord> | null {
    const { kv } = getNorenEnv()
    if (!kv) return null
    if (this.cachedKv !== kv || !this.cachedL2) {
      this.cachedKv = kv
      this.cachedL2 = new CloudflareKvCacheStore(kv, {
        prefix: HELP_KV_PREFIX,
        validate: isHelpListCacheRecord,
      })
    }
    return this.cachedL2
  }

  protected override evaluateL1(
    _key: ResellerLocale,
    record: HelpListCacheRecord,
    now: number,
    meta?: L1CacheMeta,
  ): L1Evaluation<ResellerHelpListResponse> {
    return isL1EntryFresh(record.fetchedAt, meta, now, L1_FRESH_MS, L2_FRESH_MS)
      ? { status: 'fresh', result: record.data }
      : { status: 'stale' }
  }

  protected override evaluateL2(
    _key: ResellerLocale,
    record: HelpListCacheRecord,
    now: number,
  ): L2Evaluation<HelpListCacheRecord, ResellerHelpListResponse> {
    return now - record.fetchedAt < L2_FRESH_MS
      ? { status: 'fresh', result: record.data, promoteToL1: true }
      : { status: 'miss' }
  }

  protected override async fetchUpstream(
    locale: ResellerLocale,
    existing: HelpListCacheRecord | null,
  ): Promise<UpstreamFetchOutcome<HelpListCacheRecord, ResellerHelpListResponse>> {
    const client = getResellerClient()
    if (!client) {
      return { result: { categories: [], articles: [] } }
    }

    try {
      const data = await client.listHelpArticles({ locale })
      return {
        result: data,
        recordToPersist: { data, fetchedAt: this.now() },
        l2TtlSeconds: HELP_KV_TTL_SECONDS,
      }
    } catch {
      return { result: existing?.data ?? { categories: [], articles: [] } }
    }
  }
}

/** Multi-tier bounded L1 + L2 KV cache resource for individual published help articles. */
export class HelpArticleEdgeResource extends AbstractTieredEdgeResource<
  string,
  HelpArticleCacheRecord,
  ResellerHelpDetailResponse | null
> {
  private cachedKv: KVNamespace | null = null
  private cachedL2: CloudflareKvCacheStore<HelpArticleCacheRecord> | null = null
  private readonly seenKeys = new Set<string>()

  constructor() {
    super({
      l1: new MemoryCacheStore<HelpArticleCacheRecord>({ maxEntries: HELP_ARTICLE_L1_MAX_ENTRIES }),
      scheduleBackground: safeWaitUntil,
    })
  }

  protected override checkPrecondition(key: string): PreconditionCheck<ResellerHelpDetailResponse | null> {
    if (!parseHelpArticleKey(key) || !getNorenEnv().configured) {
      return { ok: false, result: null }
    }
    return { ok: true }
  }

  protected override getL2Store(): EdgeCacheStore<HelpArticleCacheRecord> | null {
    const { kv } = getNorenEnv()
    if (!kv) return null
    if (this.cachedKv !== kv || !this.cachedL2) {
      this.cachedKv = kv
      this.cachedL2 = new CloudflareKvCacheStore(kv, {
        prefix: HELP_ARTICLE_KV_PREFIX,
        validate: isHelpArticleCacheRecord,
      })
    }
    return this.cachedL2
  }

  protected override evaluateL1(
    _key: string,
    record: HelpArticleCacheRecord,
    now: number,
    meta?: L1CacheMeta,
  ): L1Evaluation<ResellerHelpDetailResponse | null> {
    return isL1EntryFresh(record.fetchedAt, meta, now, L1_FRESH_MS, L2_FRESH_MS)
      ? { status: 'fresh', result: record.data }
      : { status: 'stale' }
  }

  protected override evaluateL2(
    _key: string,
    record: HelpArticleCacheRecord,
    now: number,
  ): L2Evaluation<HelpArticleCacheRecord, ResellerHelpDetailResponse | null> {
    return now - record.fetchedAt < L2_FRESH_MS
      ? { status: 'fresh', result: record.data, promoteToL1: true }
      : { status: 'miss' }
  }

  protected override onRecordHit(key: string): void {
    if (this.seenKeys.size < 1000) this.seenKeys.add(key)
  }

  protected override onRecordPersisted(key: string): void {
    if (this.seenKeys.size < 1000) this.seenKeys.add(key)
  }

  protected override async fetchUpstream(
    key: string,
    existing: HelpArticleCacheRecord | null,
  ): Promise<UpstreamFetchOutcome<HelpArticleCacheRecord, ResellerHelpDetailResponse | null>> {
    const parsed = parseHelpArticleKey(key)
    const client = parsed ? getResellerClient() : null
    if (!parsed || !client) {
      return { result: null }
    }
    try {
      const data = await client.getHelpArticle(parsed.slug, parsed.locale)
      return {
        result: data,
        recordToPersist: { data, fetchedAt: this.now() },
        l2TtlSeconds: HELP_KV_TTL_SECONDS,
      }
    } catch (err) {
      if (err instanceof ResellerClientError && err.status === 404) {
        return { result: null }
      }
      return { result: existing?.data ?? null }
    }
  }

  /** Purge L1 and all known/listed L2 KV entries for cached help articles. */
  async purgeAllArticles(): Promise<void> {
    const keys = new Set<string>(this.seenKeys)
    const { kv } = getNorenEnv()
    if (kv && typeof kv.list === 'function') {
      try {
        let cursor: string | undefined
        do {
          const page = await kv.list({ prefix: HELP_ARTICLE_KV_PREFIX, cursor })
          for (const entry of page.keys) {
            if (entry.name.startsWith(HELP_ARTICLE_KV_PREFIX)) {
              keys.add(entry.name.slice(HELP_ARTICLE_KV_PREFIX.length))
            }
          }
          cursor = page.list_complete ? undefined : page.cursor
        } while (cursor)
      } catch {
        // Non-fatal KV list failure; fall back to isolate seenKeys.
      }
    }
    this.seenKeys.clear()
    await this.purgeAll([...keys])
  }
}

const catalogResource = new CatalogEdgeResource()
const helpListResource = new HelpListEdgeResource()
const helpArticleResource = new HelpArticleEdgeResource()

/** Load the curated reseller store catalog via L1 (10s) -> L2 KV (5m SWR / 24h stale fallback) -> Upstream. */
export async function getCachedCatalog(locale: ResellerLocale = 'en-US'): Promise<CatalogLoadResult> {
  return catalogResource.load(locale)
}

/** Deduplicate catalog loads within a single React server render pass. */
export const getRequestCatalog = cache(async (locale: ResellerLocale = 'en-US'): Promise<CatalogLoadResult> => {
  return getCachedCatalog(locale)
})

/** Resolve the webhook HMAC secret from explicit env or the synced `X-Reseller-Webhook-Key`. */
export async function getWebhookSecret(): Promise<string | null> {
  return catalogResource.getWebhookSecret()
}

/** Load published help categories & articles via L1 -> L2 KV -> Upstream with graceful empty fallback. */
export async function getCachedHelpList(locale: ResellerLocale = 'en-US'): Promise<ResellerHelpListResponse> {
  return helpListResource.load(locale)
}

export const getRequestHelpList = cache(async (locale: ResellerLocale = 'en-US'): Promise<ResellerHelpListResponse> => {
  return getCachedHelpList(locale)
})

/** Load a published help article via bounded L1 -> L2 KV -> Upstream, enforcing `HELP_SLUG_RE`. */
export async function getCachedHelpArticle(
  slug: string,
  locale: ResellerLocale = 'en-US',
): Promise<ResellerHelpDetailResponse | null> {
  if (!HELP_SLUG_RE.test(slug)) return null
  return helpArticleResource.load(`${locale}:${slug}`)
}

export const getRequestHelpArticle = cache(
  async (slug: string, locale: ResellerLocale = 'en-US'): Promise<ResellerHelpDetailResponse | null> => {
    return getCachedHelpArticle(slug, locale)
  },
)

/** Purge all cached localized catalogs and help guides from L1 isolate memory and L2 KV (`NOREN_CACHE`). */
export async function purgeCatalogCache(): Promise<void> {
  await Promise.allSettled([
    catalogResource.purgeAll(resellerLocales),
    helpListResource.purgeAll(resellerLocales),
    helpArticleResource.purgeAllArticles(),
  ])
}
