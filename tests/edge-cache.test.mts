import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  AbstractTieredEdgeResource,
  CloudflareKvCacheStore,
  isL1EntryFresh,
  MemoryCacheStore,
  type KvNamespaceLike,
  type L1CacheMeta,
  type L1Evaluation,
  type L2Evaluation,
  type UpstreamFetchOutcome,
} from '../src/server/cache-engine.ts'

interface SampleRecord {
  readonly value: string
  readonly fetchedAt: number
}

function isSampleRecord(value: unknown): value is SampleRecord {
  return (
    typeof value === 'object'
    && value !== null
    && 'value' in value
    && typeof value.value === 'string'
    && 'fetchedAt' in value
    && typeof value.fetchedAt === 'number'
  )
}

function createFakeKv() {
  const store = new Map<string, string>()
  const gets: string[] = []
  const kv: KvNamespaceLike = {
    async get<T = unknown>(key: string): Promise<T | null> {
      gets.push(key)
      const raw = store.get(key)
      return raw === undefined ? null : (JSON.parse(raw) as T)
    },
    async put(key: string, value: string): Promise<void> {
      store.set(key, value)
    },
    async delete(key: string): Promise<void> {
      store.delete(key)
    },
  }
  return {
    kv,
    gets,
    seed(key: string, value: SampleRecord) {
      store.set(key, JSON.stringify(value))
    },
  }
}

class WindowedTieredResource extends AbstractTieredEdgeResource<
  string,
  SampleRecord,
  { state: 'ok'; value: string; stale: boolean } | { state: 'miss' }
> {
  private readonly l1FreshMs = 10_000
  private readonly l2FreshMs = 300_000
  private readonly onFetch: () => Promise<SampleRecord>

  constructor(options: {
    now: () => number
    l1: MemoryCacheStore<SampleRecord>
    l2: CloudflareKvCacheStore<SampleRecord>
    onHit: (tier: 'l1' | 'l2') => void
    onFetch: () => Promise<SampleRecord>
    scheduleBackground: (task: Promise<void>) => void
  }) {
    super({
      l1: options.l1,
      l2: options.l2,
      now: options.now,
      onRecordHit: (_k, _r, tier) => options.onHit(tier),
      scheduleBackground: options.scheduleBackground,
    })
    this.onFetch = options.onFetch
  }

  protected override evaluateL1(
    _key: string,
    record: SampleRecord,
    now: number,
    meta?: L1CacheMeta,
  ): L1Evaluation<{ state: 'ok'; value: string; stale: boolean } | { state: 'miss' }> {
    if (!isL1EntryFresh(record.fetchedAt, meta, now, this.l1FreshMs, this.l2FreshMs)) {
      return { status: 'stale' }
    }
    return {
      status: 'fresh',
      result: { state: 'ok', value: record.value, stale: meta?.stale ?? false },
    }
  }

  protected override evaluateL2(
    _key: string,
    record: SampleRecord,
    now: number,
  ): L2Evaluation<SampleRecord, { state: 'ok'; value: string; stale: boolean } | { state: 'miss' }> {
    if (now - record.fetchedAt < this.l2FreshMs) {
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

  protected override async fetchUpstream(): Promise<
    UpstreamFetchOutcome<SampleRecord, { state: 'ok'; value: string; stale: boolean } | { state: 'miss' }>
  > {
    const record = await this.onFetch()
    return {
      result: { state: 'ok', value: record.value, stale: false },
      recordToPersist: record,
      l2TtlSeconds: 86_400,
    }
  }
}

test('L2-promoted records hit L1 for L1_FRESH_MS even >10s after origin fetch without mutating fetchedAt', async () => {
  let now = 30_000
  const l1 = new MemoryCacheStore<SampleRecord>({ now: () => now })
  const fake = createFakeKv()
  // Origin fetched 20s ago (past 10s L1 window, well within 5m L2 window).
  fake.seed('item:en-US', { value: 'catalog-v1', fetchedAt: 10_000 })
  const l2 = new CloudflareKvCacheStore<SampleRecord>(fake.kv, { prefix: 'item:', validate: isSampleRecord })

  const hits: Array<'l1' | 'l2'> = []
  const bgTasks: Promise<void>[] = []
  let fetchCount = 0

  const resource = new WindowedTieredResource({
    now: () => now,
    l1,
    l2,
    onHit: tier => hits.push(tier),
    onFetch: async () => {
      fetchCount += 1
      return { value: 'catalog-v2', fetchedAt: now }
    },
    scheduleBackground: task => bgTasks.push(task),
  })

  // First load reads L2 KV and promotes to L1 while preserving origin fetchedAt.
  const r1 = await resource.load('en-US')
  assert.deepEqual(r1, { state: 'ok', value: 'catalog-v1', stale: false })
  assert.deepEqual(hits, ['l2'])
  assert.equal(fake.gets.length, 1)
  assert.equal((await l1.get('en-US'))?.fetchedAt, 10_000)

  // 5s after promotion (25s after origin fetch): must hit L1 with zero additional KV reads.
  now = 35_000
  const r2 = await resource.load('en-US')
  assert.deepEqual(r2, { state: 'ok', value: 'catalog-v1', stale: false })
  assert.deepEqual(hits, ['l2', 'l1'])
  assert.equal(fake.gets.length, 1)

  // 10s after promotion: L1 expires and re-reads L2 KV without calling upstream.
  now = 40_000
  const r3 = await resource.load('en-US')
  assert.deepEqual(r3, { state: 'ok', value: 'catalog-v1', stale: false })
  assert.deepEqual(hits, ['l2', 'l1', 'l2'])
  assert.equal(fake.gets.length, 2)
  assert.equal(fetchCount, 0)

  // Past 5m L2 freshness: SWR serves stale immediately and schedules background refresh.
  now = 320_000
  const r4 = await resource.load('en-US')
  assert.deepEqual(r4, { state: 'ok', value: 'catalog-v1', stale: true })
  await Promise.all(bgTasks)
  assert.equal(fetchCount, 1)

  const r5 = await resource.load('en-US')
  assert.deepEqual(r5, { state: 'ok', value: 'catalog-v2', stale: false })
})

test('MemoryCacheStore evicts least recently used entries when bounded by maxEntries', async () => {
  const mem = new MemoryCacheStore<string>({ maxEntries: 3 })
  await mem.set('a', '1')
  await mem.set('b', '2')
  await mem.set('c', '3')

  // Touch 'a' so 'b' becomes least recently used.
  assert.equal(await mem.get('a'), '1')

  await mem.set('d', '4')
  assert.equal(mem.size, 3)
  assert.equal(await mem.get('b'), null)
  assert.equal(await mem.get('a'), '1')
  assert.equal(await mem.get('c'), '3')
  assert.equal(await mem.get('d'), '4')
})
