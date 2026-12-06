'use client'

import { useRouter } from 'next/navigation'
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Modal } from '@mantine/core'
import type { ResellerAuthLogoutResponse, ResellerBuyerProfileResponse, ResellerLocale } from '@misebako/sdk/schemas'
import { StaySignedInPrompt } from '@/components/orders/stay-signed-in-prompt'
import { useNorenMessages } from '@/i18n/context'

const AUTH_CHANNEL_NAME = 'noren:auth'
const AUTH_STORAGE_KEY = 'noren:auth-sync'
let cachedAuthTabId: string | null = null
function getAuthTabId(): string {
  if (!cachedAuthTabId) {
    cachedAuthTabId =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `tab-${Math.random().toString(36).slice(2)}`
  }
  return cachedAuthTabId
}

export interface BuyerSignOutOptions {
  scope?: 'current' | 'others' | 'all' | 'one'
  sessionId?: string
}

export type BuyerSignOutResult =
  | { ok: true; data: ResellerAuthLogoutResponse }
  | { ok: false; code?: string }

export interface BuyerContextValue {
  session: ResellerBuyerProfileResponse | null
  loading: boolean
  refresh: () => Promise<boolean>
  signOut: (opts?: BuyerSignOutOptions) => Promise<BuyerSignOutResult>
  broadcastAuth: (kind: 'signin' | 'signout') => void
  openStaySignedInPrompt: () => void
}

const BuyerContext = createContext<BuyerContextValue | null>(null)

export function BuyerProvider({
  locale,
  hasBuyerSession = true,
  children,
}: {
  locale: ResellerLocale
  hasBuyerSession?: boolean
  children: ReactNode
}) {
  const router = useRouter()
  const msgs = useNorenMessages()
  const [session, setSession] = useState<ResellerBuyerProfileResponse | null>(null)
  const [loading, setLoading] = useState(hasBuyerSession)
  const [stayPromptOpen, setStayPromptOpen] = useState(false)
  const fetchedForHintRef = useRef(false)

  const refresh = useCallback(async (): Promise<boolean> => {
    try {
      const res = await fetch('/api/auth/session', { method: 'GET', cache: 'no-store' })
      if (!res.ok) {
        if (res.status === 401) {
          setSession(null)
          return true
        }
        return false
      }
      const payload = (await res.json().catch(() => null)) as {
        authenticated?: boolean
        session?: ResellerBuyerProfileResponse | null
      } | null
      const nextSession = payload?.authenticated && payload.session ? payload.session : null
      fetchedForHintRef.current = Boolean(nextSession)
      setSession(nextSession)
      return true
    } catch {
      return false
    } finally {
      setLoading(false)
    }
  }, [])

  const broadcastAuth = useCallback((kind: 'signin' | 'signout') => {
    if (typeof window === 'undefined') return
    try {
      if ('BroadcastChannel' in window) {
        const ch = new BroadcastChannel(AUTH_CHANNEL_NAME)
        ch.postMessage({ type: kind, sender: getAuthTabId(), at: Date.now() })
        ch.close()
      }
    } catch {
      // Ignore BroadcastChannel errors
    }
    try {
      window.localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify({ type: kind, at: Date.now() }))
    } catch {
      // Ignore localStorage errors
    }
  }, [])

  useEffect(() => {
    if (!hasBuyerSession) {
      fetchedForHintRef.current = false
      setLoading(false)
      return
    }
    if (fetchedForHintRef.current) return
    fetchedForHintRef.current = true
    void refresh()
  }, [hasBuyerSession, refresh])

  useEffect(() => {
    if (typeof window === 'undefined') return
    let channel: BroadcastChannel | null = null

    const handleSync = (kind?: string) => {
      if (kind === 'signout') {
        setSession(null)
        router.refresh()
      } else if (kind === 'signin') {
        void refresh()
        router.refresh()
      }
    }

    try {
      if ('BroadcastChannel' in window) {
        channel = new BroadcastChannel(AUTH_CHANNEL_NAME)
        channel.onmessage = event => {
          const data = event.data as { type?: string; sender?: string } | null
          if (data?.sender === getAuthTabId()) return
          handleSync(data?.type)
        }
      }
    } catch {
      // Ignore BroadcastChannel errors
    }

    const onStorage = (event: StorageEvent) => {
      if (event.key !== AUTH_STORAGE_KEY || !event.newValue) return
      try {
        const parsed = JSON.parse(event.newValue) as { type?: string }
        handleSync(parsed.type)
      } catch {
        // Ignore malformed payloads
      }
    }

    window.addEventListener('storage', onStorage)
    return () => {
      window.removeEventListener('storage', onStorage)
      try {
        channel?.close()
      } catch {
        // Ignore channel close errors
      }
    }
  }, [refresh, router])

  const signOut = useCallback(async (opts?: BuyerSignOutOptions): Promise<BuyerSignOutResult> => {
    try {
      const res = await fetch('/api/auth/logout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          scope: opts?.scope ?? 'current',
          ...(opts?.sessionId ? { sessionId: opts.sessionId } : {}),
        }),
      })
      const payload = (await res.json().catch(() => null)) as (ResellerAuthLogoutResponse & { code?: string }) | null
      if (!res.ok || !payload) {
        return { ok: false, code: payload?.code }
      }
      if (payload.signedOut) {
        fetchedForHintRef.current = false
        setSession(null)
        broadcastAuth('signout')
        router.refresh()
      } else {
        await refresh()
      }
      return { ok: true, data: payload }
    } catch {
      return { ok: false, code: 'upstream_unreachable' }
    }
  }, [broadcastAuth, refresh, router])

  const openStaySignedInPrompt = useCallback(() => {
    setStayPromptOpen(true)
  }, [])

  const value = useMemo<BuyerContextValue>(
    () => ({ session, loading, refresh, signOut, broadcastAuth, openStaySignedInPrompt }),
    [session, loading, refresh, signOut, broadcastAuth, openStaySignedInPrompt],
  )

  return (
    <BuyerContext.Provider value={value}>
      {children}
      <Modal
        opened={stayPromptOpen}
        onClose={() => setStayPromptOpen(false)}
        title={msgs.account.staySignedIn.title}
        centered
        size="sm"
        radius="md"
        closeButtonProps={{ 'aria-label': msgs.nav.close }}
      >
        {stayPromptOpen && (
          <StaySignedInPrompt
            locale={locale}
            showHeader={false}
            onDone={async () => {
              setStayPromptOpen(false)
              await refresh()
              router.refresh()
            }}
          />
        )}
      </Modal>
    </BuyerContext.Provider>
  )
}

export function useBuyer(): BuyerContextValue {
  const ctx = useContext(BuyerContext)
  if (!ctx) {
    return {
      session: null,
      loading: false,
      refresh: async () => false,
      signOut: async () => ({ ok: false }),
      broadcastAuth: () => undefined,
      openStaySignedInPrompt: () => undefined,
    }
  }
  return ctx
}
