import { env as cfEnv, waitUntil as cfWaitUntil } from 'cloudflare:workers'
import { createResellerClient, type ResellerEdgeClient } from '@misebako/sdk/client'
import type { ResellerLocale } from '@misebako/sdk/schemas'

export type NorenEnv =
  | {
      configured: true
      upstreamOrigin: string
      apiKey: string
      webhookSecret: string | null
      kv: KVNamespace | null
    }
  | {
      configured: false
      kv: KVNamespace | null
    }

let lastRawOrigin: string | undefined
let lastParsedOrigin: string | null = null
const clientCache = new Map<string, ResellerEdgeClient>()
const MAX_CACHED_CLIENTS = 16

function readVar(name: string): string | undefined {
  const cfRecord = cfEnv as unknown as Record<string, unknown> | undefined
  const fromCf = cfRecord?.[name]
  if (typeof fromCf === 'string' && fromCf.trim().length > 0) return fromCf.trim()
  if (typeof process !== 'undefined' && process.env?.[name]?.trim()) {
    return process.env[name].trim()
  }
  return undefined
}

function readKvBinding(): KVNamespace | null {
  const cfRecord = cfEnv as unknown as Record<string, unknown> | undefined
  const binding = cfRecord?.NOREN_CACHE
  if (binding && typeof (binding as KVNamespace).get === 'function') {
    return binding as KVNamespace
  }
  return null
}

/** Read Worker environment bindings and secrets for the Noren storefront. */
export function getNorenEnv(): NorenEnv {
  const kv = readKvBinding()
  const rawOrigin = readVar('UPSTREAM_ORIGIN')
  const apiKey = readVar('MIS_API_KEY')
  const webhookSecret = readVar('MIS_WEBHOOK_SECRET') ?? null

  if (!rawOrigin || !apiKey) {
    return { configured: false, kv }
  }

  let upstreamOrigin: string | null
  if (rawOrigin === lastRawOrigin) {
    upstreamOrigin = lastParsedOrigin
  } else {
    try {
      const parsed = new URL(rawOrigin)
      upstreamOrigin = parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.origin : null
    } catch {
      upstreamOrigin = null
    }
    lastRawOrigin = rawOrigin
    lastParsedOrigin = upstreamOrigin
  }

  if (!upstreamOrigin) {
    return { configured: false, kv }
  }

  return {
    configured: true,
    upstreamOrigin,
    apiKey,
    webhookSecret,
    kv,
  }
}

/** Instantiate (or reuse per isolate) an upstream `@misebako/sdk` client when configured. */
export function getResellerClient(locale?: ResellerLocale) {
  const config = getNorenEnv()
  if (!config.configured) return null
  const cacheKey = `${config.upstreamOrigin}\0${config.apiKey}\0${locale ?? ''}`
  const existing = clientCache.get(cacheKey)
  if (existing) return existing

  const client = createResellerClient({
    upstreamOrigin: config.upstreamOrigin,
    apiKey: config.apiKey,
    fetcher: locale ? (input, init) => {
      const headers = new Headers(init?.headers)
      headers.set('Accept-Language', locale)
      return fetch(input, { ...init, headers })
    } : undefined,
  })
  if (clientCache.size >= MAX_CACHED_CLIENTS) {
    const oldestKey = clientCache.keys().next().value
    if (oldestKey !== undefined) clientCache.delete(oldestKey)
  }
  clientCache.set(cacheKey, client)
  return client
}

/** Schedule background work via Cloudflare `waitUntil` without throwing outside a request context. */
export function safeWaitUntil(promise: Promise<unknown>): void {
  try {
    cfWaitUntil(promise)
  } catch {
    void promise.catch(() => {})
  }
}
