import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  AbstractTieredEdgeResource,
  CloudflareKvCacheStore,
  MemoryCacheStore,
  type KvNamespaceLike,
  type L1Evaluation,
  type L2Evaluation,
  type PreconditionCheck,
  type TieredResourceOptions,
  type UpstreamFetchOutcome,
} from '../src/server/cache-engine.ts'
import {
  AbstractCookieCodec,
  BuyerSessionCookieCodec,
  QuoteSessionCookieCodec,
  ReferralCookieCodec,
} from '../src/server/cookie-codec.ts'
import { CART_MAX_ITEMS, CART_MAX_QTY, CART_STORAGE_KEY } from '../src/shared/cart-codec.ts'
import {
  CartEventStore,
  LocalStorageCartAdapter,
  MemoryCartAdapter,
  type CartStorageLike,
} from '../src/shared/cart-store.ts'

// --- Multi-Tier Edge Cache Engine ---

interface TestRecord {
  readonly value: string
  readonly etag: string
  readonly fetchedAt: number
}

type TestLoadResult =
  | { readonly state: 'ok'; readonly value: string; readonly stale: boolean }
  | { readonly state: 'unconfigured' }
  | { readonly state: 'error' }

function isTestRecord(value: unknown): value is TestRecord {
  if (typeof value !== 'object' || value === null) return false
  return (
    'value' in value
    && typeof value.value === 'string'
    && 'etag' in value
    && typeof value.etag === 'string'
    && 'fetchedAt' in value
    && typeof value.fetchedAt === 'number'
  )
}

function createFakeKv(): {
  kv: KvNamespaceLike
  puts: Array<{ key: string; value: string; expirationTtl?: number }>
  deletes: string[]
  gets: string[]
  seed(key: string, value: unknown): void
  setFailures(flags: { get?: boolean; put?: boolean; delete?: boolean }): void
} {
  const store = new Map<string, string>()
  const puts: Array<{ key: string; value: string; expirationTtl?: number }> = []
  const deletes: string[] = []
  const gets: string[] = []
  let failGet = false
  let failPut = false
  let failDelete = false

  const kv: KvNamespaceLike = {
    async get<ExpectedValue = unknown>(key: string, _type: 'json'): Promise<ExpectedValue | null> {
      gets.push(key)
      if (failGet) throw new Error('KV get failure')
      const raw = store.get(key)
      if (raw === undefined) return null
      return JSON.parse(raw) as ExpectedValue
    },
    async put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void> {
      puts.push({ key, value, expirationTtl: options?.expirationTtl })
      if (failPut) throw new Error('KV put failure')
      store.set(key, value)
    },
    async delete(key: string): Promise<void> {
      deletes.push(key)
      if (failDelete) throw new Error('KV delete failure')
      store.delete(key)
    },
  }

  return {
    kv,
    puts,
    deletes,
    gets,
    seed(key: string, value: unknown) {
      store.set(key, JSON.stringify(value))
    },
    setFailures(flags: { get?: boolean; put?: boolean; delete?: boolean }) {
      failGet = Boolean(flags.get)
      failPut = Boolean(flags.put)
      failDelete = Boolean(flags.delete)
    },
  }
}

class TestTieredResource extends AbstractTieredEdgeResource<string, TestRecord, TestLoadResult> {
  readonly fetcher: (key: string, existing: TestRecord | null) => Promise<UpstreamFetchOutcome<TestRecord, TestLoadResult>>
  private readonly l1TtlMs: number
  private readonly l2TtlMs: number

  constructor(
    fetcher: (key: string, existing: TestRecord | null) => Promise<UpstreamFetchOutcome<TestRecord, TestLoadResult>>,
    options: TieredResourceOptions<string, TestRecord, TestLoadResult> & {
      readonly l1TtlMs?: number
      readonly l2TtlMs?: number
    } = {},
  ) {
    super(options)
    this.fetcher = fetcher
    this.l1TtlMs = options.l1TtlMs ?? 10_000
    this.l2TtlMs = options.l2TtlMs ?? 60_000
  }

  protected override evaluateL1(_key: string, record: TestRecord, now: number): L1Evaluation<TestLoadResult> {
    if (now - record.fetchedAt < this.l1TtlMs) {
      return { status: 'fresh', result: { state: 'ok', value: record.value, stale: false } }
    }
    return { status: 'stale' }
  }

  protected override evaluateL2(_key: string, record: TestRecord, now: number): L2Evaluation<TestRecord, TestLoadResult> {
    if (now - record.fetchedAt < this.l2TtlMs) {
      return {
        status: 'fresh',
        result: { state: 'ok', value: record.value, stale: false },
        promoteToL1: true,
      }
    }
    return {
      status: 'swr',
      result: { state: 'ok', value: record.value, stale: true },
      promoteToL1: true,
      existing: record,
    }
  }

  protected override fetchUpstream(
    key: string,
    existing: TestRecord | null,
  ): Promise<UpstreamFetchOutcome<TestRecord, TestLoadResult>> {
    return this.fetcher(key, existing)
  }
}

test('MemoryCacheStore stores, expires by clock, deletes, and clears entries', async () => {
  let currentNow = 1_000
  const mem = new MemoryCacheStore<string>({ now: () => currentNow })

  await mem.set('a', 'alpha')
  await mem.set('b', 'beta', 5)
  assert.equal(await mem.get('a'), 'alpha')
  assert.equal(await mem.get('b'), 'beta')
  assert.equal(await mem.get('missing'), null)

  currentNow = 5_999
  assert.equal(await mem.get('b'), 'beta')

  currentNow = 6_000
  assert.equal(await mem.get('b'), null)
  assert.equal(await mem.get('a'), 'alpha')

  await mem.delete('a')
  assert.equal(await mem.get('a'), null)

  await mem.set('c', 'gamma')
  assert.equal(mem.size, 1)
  await mem.clear()
  assert.equal(mem.size, 0)
})

test('CloudflareKvCacheStore validates payloads, prefixes keys, and swallows KV errors', async () => {
  const fake = createFakeKv()
  const kvStore = new CloudflareKvCacheStore<TestRecord>(fake.kv, {
    prefix: 'test:v1:',
    validate: isTestRecord,
  })

  await kvStore.set('en-US', { value: 'hello', etag: '"1"', fetchedAt: 100 }, 300)
  assert.equal(fake.puts.length, 1)
  assert.equal(fake.puts[0]?.key, 'test:v1:en-US')
  assert.equal(fake.puts[0]?.expirationTtl, 300)

  assert.deepEqual(await kvStore.get('en-US'), { value: 'hello', etag: '"1"', fetchedAt: 100 })

  fake.seed('test:v1:corrupt', { bad: true })
  assert.equal(await kvStore.get('corrupt'), null)

  fake.setFailures({ get: true, put: true, delete: true })
  assert.equal(await kvStore.get('en-US'), null)
  await kvStore.set('en-US', { value: 'ignored', etag: '"2"', fetchedAt: 200 }, 60)
  await kvStore.delete('en-US')
})

test('AbstractTieredEdgeResource serves L1 fresh hits without touching L2 or upstream', async () => {
  const currentNow = 20_000
  const l1 = new MemoryCacheStore<TestRecord>({ now: () => currentNow })
  const fake = createFakeKv()
  const l2 = new CloudflareKvCacheStore<TestRecord>(fake.kv, { prefix: 'res:', validate: isTestRecord })
  let fetchCount = 0
  const hits: Array<'l1' | 'l2'> = []

  await l1.set('en-US', { value: 'cached-l1', etag: '"e1"', fetchedAt: 15_000 })

  const resource = new TestTieredResource(
    async () => {
      fetchCount += 1
      return { result: { state: 'error' } }
    },
    {
      l1,
      l2,
      now: () => currentNow,
      onRecordHit: (_key, _record, tier) => hits.push(tier),
    },
  )

  const result = await resource.load('en-US')
  assert.deepEqual(result, { state: 'ok', value: 'cached-l1', stale: false })
  assert.equal(fetchCount, 0)
  assert.equal(fake.gets.length, 0)
  assert.deepEqual(hits, ['l1'])
})

test('AbstractTieredEdgeResource deduplicates concurrent loads via single-flight inflightSync', async () => {
  const currentNow = 50_000
  const fake = createFakeKv()
  const l2 = new CloudflareKvCacheStore<TestRecord>(fake.kv, { prefix: 'res:', validate: isTestRecord })
  let fetchCount = 0
  let persistedCount = 0
  let releaseFetch: (() => void) | undefined

  const resource = new TestTieredResource(
    async (key) => {
      fetchCount += 1
      await new Promise<void>((resolve) => {
        releaseFetch = resolve
      })
      const record: TestRecord = { value: `upstream:${key}`, etag: '"u1"', fetchedAt: currentNow }
      return {
        result: { state: 'ok', value: record.value, stale: false },
        recordToPersist: record,
        l2TtlSeconds: 120,
      }
    },
    {
      l2,
      now: () => currentNow,
      onRecordPersisted: () => {
        persistedCount += 1
      },
    },
  )

  const p1 = resource.load('en-US')
  const p2 = resource.load('en-US')
  assert.equal(p1, p2)

  // Allow microtasks to reach the suspended fetch
  await new Promise(resolve => setTimeout(resolve, 0))
  assert.equal(fetchCount, 1)
  releaseFetch?.()

  const [r1, r2] = await Promise.all([p1, p2])
  assert.deepEqual(r1, { state: 'ok', value: 'upstream:en-US', stale: false })
  assert.deepEqual(r2, { state: 'ok', value: 'upstream:en-US', stale: false })
  assert.equal(fetchCount, 1)
  assert.equal(persistedCount, 1)
  assert.equal(fake.puts[0]?.key, 'res:en-US')
  assert.equal(fake.puts[0]?.expirationTtl, 120)
})

test('AbstractTieredEdgeResource promotes fresh L2 entries to L1 without calling upstream', async () => {
  const currentNow = 30_000
  const l1 = new MemoryCacheStore<TestRecord>({ now: () => currentNow })
  const fake = createFakeKv()
  fake.seed('res:zh-CN', { value: 'from-l2', etag: '"e2"', fetchedAt: 10_000 })
  const l2 = new CloudflareKvCacheStore<TestRecord>(fake.kv, { prefix: 'res:', validate: isTestRecord })
  let fetchCount = 0

  const resource = new TestTieredResource(
    async () => {
      fetchCount += 1
      return { result: { state: 'error' } }
    },
    { l1, l2, now: () => currentNow, l1TtlMs: 10_000, l2TtlMs: 60_000 },
  )

  const first = await resource.load('zh-CN')
  assert.deepEqual(first, { state: 'ok', value: 'from-l2', stale: false })
  assert.equal(fetchCount, 0)
  assert.equal(fake.gets.length, 1)

  // L1 now holds the promoted entry, though evaluateL1 checks fetchedAt against currentNow.
  assert.deepEqual(await l1.get('zh-CN'), { value: 'from-l2', etag: '"e2"', fetchedAt: 10_000 })
})

test('AbstractTieredEdgeResource serves SWR stale L2 hits immediately and deduplicates background refresh', async () => {
  const currentNow = 200_000
  const l1 = new MemoryCacheStore<TestRecord>({ now: () => currentNow })
  const fake = createFakeKv()
  fake.seed('res:en-US', { value: 'stale-l2', etag: '"old-etag"', fetchedAt: 10_000 })
  const l2 = new CloudflareKvCacheStore<TestRecord>(fake.kv, { prefix: 'res:', validate: isTestRecord })

  const bgTasks: Promise<void>[] = []
  const seenEtags: Array<string | null> = []
  let releaseBg: (() => void) | undefined

  const resource = new TestTieredResource(
    async (_key, existing) => {
      seenEtags.push(existing?.etag ?? null)
      await new Promise<void>((resolve) => {
        releaseBg = resolve
      })
      const refreshed: TestRecord = { value: 'fresh-bg', etag: '"new-etag"', fetchedAt: currentNow }
      return {
        result: { state: 'ok', value: refreshed.value, stale: false },
        recordToPersist: refreshed,
        l2TtlSeconds: 600,
      }
    },
    {
      l1,
      l2,
      now: () => currentNow,
      l1TtlMs: 10_000,
      l2TtlMs: 60_000,
      scheduleBackground: task => {
        bgTasks.push(task)
      },
    },
  )

  const res1 = await resource.load('en-US')
  assert.deepEqual(res1, { state: 'ok', value: 'stale-l2', stale: true })
  assert.equal(bgTasks.length, 1)

  // Second load while L1 has stale entry triggers another L2 SWR read, but inflightBg deduplicates the upstream call.
  const res2 = await resource.load('en-US')
  assert.deepEqual(res2, { state: 'ok', value: 'stale-l2', stale: true })
  assert.equal(bgTasks.length, 1)
  assert.deepEqual(seenEtags, ['"old-etag"'])

  releaseBg?.()
  await Promise.all(bgTasks)

  const res3 = await resource.load('en-US')
  assert.deepEqual(res3, { state: 'ok', value: 'fresh-bg', stale: false })
  assert.equal(fake.puts[0]?.expirationTtl, 600)
})

test('AbstractTieredEdgeResource respects precondition short-circuit and purgeAll tolerates L2 failures', async () => {
  const l1 = new MemoryCacheStore<TestRecord>()
  const fake = createFakeKv()
  const l2 = new CloudflareKvCacheStore<TestRecord>(fake.kv, { prefix: 'res:', validate: isTestRecord })
  await l1.set('en-US', { value: 'v', etag: '"1"', fetchedAt: 1 })
  fake.setFailures({ delete: true })

  let configured = false
  let fetchCalls = 0
  const resource = new TestTieredResource(
    async () => {
      fetchCalls += 1
      return { result: { state: 'error' } }
    },
    {
      l1,
      l2,
      checkPrecondition: (): PreconditionCheck<TestLoadResult> =>
        configured ? { ok: true } : { ok: false, result: { state: 'unconfigured' } },
    },
  )

  assert.deepEqual(await resource.load('en-US'), { state: 'unconfigured' })
  assert.equal(fetchCalls, 0)

  await resource.purgeAll(['en-US', 'zh-CN', 'zh-HK'])
  assert.equal(l1.size, 0)
  assert.deepEqual(fake.deletes, ['res:en-US', 'res:zh-CN', 'res:zh-HK'])

  configured = true
  assert.deepEqual(await resource.load('en-US'), { state: 'error' })
  assert.equal(fetchCalls, 1)
})

// --- Cookie Policy Hierarchy & Codecs ---

test('AbstractCookieCodec.parseCookieHeader decodes pairs and tolerates malformed sequences', () => {
  const parsed = AbstractCookieCodec.parseCookieHeader(
    ' foo=bar%20baz ; bad=%E0%A4%A; empty=; token=abc=123== ',
  )
  assert.equal(parsed.get('foo'), 'bar baz')
  assert.equal(parsed.get('bad'), '%E0%A4%A')
  assert.equal(parsed.get('empty'), '')
  assert.equal(parsed.get('token'), 'abc=123==')
})

test('BuyerSessionCookieCodec resolves names, prefers __Host cookie, and formats set/clear headers', () => {
  const codec = new BuyerSessionCookieCodec()
  assert.equal(codec.resolveCookieName(false), 'noren_buyer')
  assert.equal(codec.resolveCookieName(true), '__Host-noren_buyer')

  assert.equal(
    codec.readFromHeader('noren_buyer=http-tok; __Host-noren_buyer=https-tok'),
    'https-tok',
  )
  assert.equal(codec.readFromHeader('noren_buyer=only-http'), 'only-http')
  assert.equal(codec.readFromHeader(null), null)

  const nowMs = Date.parse('2026-06-01T00:00:00Z')
  const expiresAt = '2026-06-01T01:00:00Z'
  assert.equal(
    codec.buildSetHeader('tok+1', expiresAt, false, nowMs),
    'noren_buyer=tok%2B1; Path=/; HttpOnly; SameSite=Lax; Max-Age=3600',
  )
  assert.equal(
    codec.buildSetHeader('tok+1', expiresAt, true, nowMs),
    '__Host-noren_buyer=tok%2B1; Path=/; HttpOnly; SameSite=Lax; Max-Age=3600; Secure',
  )
  // Minimum 60s clamp & invalid date fallback (86400s)
  assert.equal(
    codec.buildSetHeader('tok', '2026-06-01T00:00:10Z', false, nowMs),
    'noren_buyer=tok; Path=/; HttpOnly; SameSite=Lax; Max-Age=60',
  )
  assert.equal(
    codec.buildSetHeader('tok', 'invalid-date', false, nowMs),
    'noren_buyer=tok; Path=/; HttpOnly; SameSite=Lax; Max-Age=86400',
  )

  assert.deepEqual(codec.formatClearHeaders(false), [
    'noren_buyer=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0',
  ])
  assert.deepEqual(codec.formatClearHeaders(true), [
    'noren_buyer=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0',
    '__Host-noren_buyer=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0; Secure',
  ])
})

test('QuoteSessionCookieCodec validates length bounds and issues session cookies based on HTTPS', () => {
  const codec = new QuoteSessionCookieCodec()
  assert.equal(codec.resolveCookieName(false), 'noren_qs')
  assert.equal(codec.resolveCookieName(true), '__Host-noren_qs')

  assert.equal(codec.readFromHeader('noren_qs=short'), null)
  const validToken = 'abcdefghijklmnop'
  const existingReq = new Request('https://shop.example/api/price-requests', {
    headers: { cookie: `__Host-noren_qs=${validToken}` },
  })
  assert.deepEqual(codec.getOrCreate(existingReq), { token: validToken })

  const freshHttpsReq = new Request('http://shop.example/api/price-requests', {
    headers: { 'x-forwarded-proto': 'https' },
  })
  const created = codec.getOrCreate(freshHttpsReq)
  assert.ok(created.token.length >= 16 && created.token.length <= 64)
  assert.ok(
    created.setCookieHeader?.startsWith(
      `__Host-noren_qs=${encodeURIComponent(created.token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000; Secure`,
    ),
  )

  const freshHttpReq = new Request('http://localhost:3000/api/price-requests')
  const createdHttp = codec.getOrCreate(freshHttpReq)
  assert.ok(
    createdHttp.setCookieHeader?.startsWith(
      `noren_qs=${encodeURIComponent(createdHttp.token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000`,
    ),
  )
  assert.ok(!createdHttp.setCookieHeader?.includes('Secure'))
})

test('ReferralCookieCodec normalizes referral codes and builds non-HttpOnly headers', () => {
  const codec = new ReferralCookieCodec()
  assert.equal(codec.resolveCookieName(false), 'noren_ref')
  assert.equal(codec.resolveCookieName(true), 'noren_ref')

  const validReq = new Request('https://shop.example/', {
    headers: { cookie: 'noren_ref= ab_12 ' },
  })
  assert.equal(codec.readFromRequest(validReq), 'AB_12')

  const badReq = new Request('https://shop.example/', {
    headers: { cookie: 'noren_ref=ab' },
  })
  assert.equal(codec.readFromRequest(badReq), null)

  assert.equal(
    codec.buildSetHeader('PARTNER_1', false),
    'noren_ref=PARTNER_1; Path=/; SameSite=Lax; Max-Age=2592000',
  )
  assert.equal(
    codec.buildSetHeader('PARTNER_1', true),
    'noren_ref=PARTNER_1; Path=/; SameSite=Lax; Max-Age=2592000; Secure',
  )
  assert.deepEqual(codec.formatClearHeaders(true), [
    'noren_ref=; Path=/; SameSite=Lax; Max-Age=0; Secure',
  ])
})

// --- Event-Driven Client Cart Store ---

function createStubStorage(): CartStorageLike & { dump(): Map<string, string> } {
  const entries = new Map<string, string>()
  return {
    getItem: key => entries.get(key) ?? null,
    setItem: (key, value) => void entries.set(key, value),
    removeItem: key => void entries.delete(key),
    dump: () => new Map(entries),
  }
}

test('LocalStorageCartAdapter persists normalized JSON and removes key when empty', () => {
  const rawStorage = createStubStorage()
  const adapter = new LocalStorageCartAdapter({ storage: rawStorage })

  assert.deepEqual(adapter.read(), [])
  adapter.write([{ skuId: 'sku-1', quantity: 2 }])
  assert.equal(rawStorage.getItem(CART_STORAGE_KEY), JSON.stringify([{ skuId: 'sku-1', quantity: 2 }]))
  assert.deepEqual(adapter.read(), [{ skuId: 'sku-1', quantity: 2 }])

  adapter.write([])
  assert.equal(rawStorage.getItem(CART_STORAGE_KEY), null)
  assert.deepEqual(adapter.read(), [])

  const brokenAdapter = new LocalStorageCartAdapter({
    storage: {
      getItem: () => {
        throw new Error('denied')
      },
      setItem: () => {
        throw new Error('denied')
      },
      removeItem: () => {
        throw new Error('denied')
      },
    },
  })
  assert.deepEqual(brokenAdapter.read(), [])
  brokenAdapter.write([{ skuId: 'sku-1', quantity: 1 }])
})

test('CartEventStore emits typed events across add, setQuantity, remove, subtractPurchased, clear, and sync', () => {
  const adapter = new MemoryCartAdapter()
  const store = new CartEventStore(adapter)

  const events: string[] = []
  const unsubChanged = store.on('cart:changed', payload => {
    events.push(`changed:${payload.lines.map(l => `${l.skuId}=${l.quantity}`).join(',')}`)
  })
  store.on('cart:added', payload => {
    events.push(`added:${payload.skuId}:${payload.added}`)
  })
  store.on('cart:removed', payload => {
    events.push(`removed:${payload.skuId}`)
  })
  store.on('cart:cleared', () => {
    events.push('cleared')
  })
  store.on('cart:synced', payload => {
    events.push(`synced:${payload.lines.length}`)
  })

  // Add within limit
  assert.deepEqual(store.add('sku-a', 2, 5, 0), { added: 2, reason: undefined })
  assert.deepEqual(store.getLines(), [{ skuId: 'sku-a', quantity: 2 }])

  // Add hitting maxPerItem
  assert.deepEqual(store.add('sku-a', 10, 5, 0), { added: 3, reason: undefined })
  assert.deepEqual(store.add('sku-a', 1, 5, 0), { added: 0, reason: 'limit' })

  // Set quantity updates existing and enforces slot limit with configuredCount
  store.setQuantity('sku-a', 4, 5, 0)
  store.setQuantity('sku-b', 2, CART_MAX_QTY, CART_MAX_ITEMS - 1) // 1 fixed + 9 configured = full, sku-b rejected
  assert.deepEqual(store.getLines(), [{ skuId: 'sku-a', quantity: 4 }])

  store.setQuantity('sku-b', 3, 10, 0)
  assert.deepEqual(store.getLines(), [
    { skuId: 'sku-a', quantity: 4 },
    { skuId: 'sku-b', quantity: 3 },
  ])

  // Subtract purchased
  store.subtractPurchased([
    { skuId: 'sku-a', quantity: 2 },
    { skuId: 'sku-b', quantity: 5 },
  ])
  assert.deepEqual(store.getLines(), [{ skuId: 'sku-a', quantity: 2 }])

  // Remove
  store.remove('sku-a')
  assert.deepEqual(store.getLines(), [])

  // Add and clear
  store.add('sku-c', 1, 5, 0)
  store.clear()
  assert.deepEqual(store.getLines(), [])

  // External storage update + syncFromStorage
  adapter.write([{ skuId: 'sku-ext', quantity: 7 }])
  unsubChanged()
  assert.deepEqual(store.syncFromStorage(), [{ skuId: 'sku-ext', quantity: 7 }])
  assert.deepEqual(store.getLines(), [{ skuId: 'sku-ext', quantity: 7 }])

  assert.deepEqual(events, [
    'changed:sku-a=2',
    'added:sku-a:2',
    'changed:sku-a=5',
    'added:sku-a:3',
    'changed:sku-a=4',
    'changed:sku-a=4',
    'changed:sku-a=4,sku-b=3',
    'changed:sku-a=2',
    'changed:',
    'removed:sku-a',
    'changed:sku-c=1',
    'added:sku-c:1',
    'changed:',
    'cleared',
    'synced:1',
  ])
})
