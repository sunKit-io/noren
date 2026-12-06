export interface RecentOrderEntry {
  id: string
  createdAt: string
  seenAt: number
}

const STORAGE_KEY = 'noren.recentOrders'
const UUID_RE = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i
const MAX_ENTRIES = 20
const LIFETIME_MS = 90 * 86_400_000

function normalizeEntries(raw: unknown): RecentOrderEntry[] {
  if (!Array.isArray(raw)) return []
  const now = Date.now()
  const cutoff = now - LIFETIME_MS
  const map = new Map<string, RecentOrderEntry>()
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const id = typeof (item as { id?: unknown }).id === 'string' ? (item as { id: string }).id.trim() : ''
    const createdAt = typeof (item as { createdAt?: unknown }).createdAt === 'string' ? (item as { createdAt: string }).createdAt : ''
    const seenAtRaw = (item as { seenAt?: unknown }).seenAt
    const seenAt = typeof seenAtRaw === 'number' && Number.isSafeInteger(seenAtRaw) ? seenAtRaw : now
    if (!UUID_RE.test(id) || !createdAt || seenAt <= cutoff || seenAt > now + 60_000) continue
    const prev = map.get(id)
    if (!prev || seenAt > prev.seenAt) {
      map.set(id, { id, createdAt, seenAt })
    }
  }
  return Array.from(map.values())
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt) || b.seenAt - a.seenAt)
    .slice(0, MAX_ENTRIES)
}

export function readRecentOrders(): RecentOrderEntry[] {
  if (typeof window === 'undefined') return []
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed = normalizeEntries(JSON.parse(raw))
    return parsed
  } catch {
    return []
  }
}

export function rememberRecentOrders(entries: Pick<RecentOrderEntry, 'id' | 'createdAt'>[]): void {
  if (typeof window === 'undefined' || entries.length === 0) return
  try {
    const now = Date.now()
    const merged = normalizeEntries([
      ...entries.map(entry => ({ id: entry.id, createdAt: entry.createdAt, seenAt: now })),
      ...readRecentOrders(),
    ])
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(merged))
  } catch {
    // Ignore storage quota or privacy mode errors
  }
}

export function forgetRecentOrders(): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.removeItem(STORAGE_KEY)
  } catch {
    // Ignore storage errors
  }
}
