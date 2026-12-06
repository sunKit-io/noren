'use client'

import type { ReactNode } from 'react'
import { zhHK } from '@misebako/i18n/zh-HK'
import { MisebakoMessagesProvider } from '@misebako/ui/messages'
import { NorenMessagesProvider } from './context'
import { zhHKMessages } from './zh-HK'

export function ZhHkLocaleProvider({ children }: { children: ReactNode }) {
  return (
    <MisebakoMessagesProvider messages={zhHK}>
      <NorenMessagesProvider messages={zhHKMessages}>{children}</NorenMessagesProvider>
    </MisebakoMessagesProvider>
  )
}
