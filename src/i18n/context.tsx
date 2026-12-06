'use client'

import { createContext, useCallback, useContext, type ReactNode } from 'react'
import { formatBuyerError } from '@misebako/i18n/overlay'
import type { NorenMessages } from './types'

export type { NorenMessages }

const NorenMessagesContext = createContext<NorenMessages | null>(null)

export function NorenMessagesProvider({ messages, children }: { messages: NorenMessages; children: ReactNode }) {
  return <NorenMessagesContext.Provider value={messages}>{children}</NorenMessagesContext.Provider>
}

export function useNorenMessages(): NorenMessages {
  const ctx = useContext(NorenMessagesContext)
  if (!ctx) {
    throw new Error('NorenMessagesProvider is required')
  }
  return ctx
}

export function useLocalizedNorenError() {
  const messages = useNorenMessages()
  return useCallback(
    (code: string | undefined | null, fallback: string) => formatBuyerError(messages.errors, code, fallback),
    [messages.errors],
  )
}
