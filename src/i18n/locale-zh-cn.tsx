'use client'

import type { ReactNode } from 'react'
import { zhCN } from '@misebako/i18n/zh-CN'
import { MisebakoMessagesProvider } from '@misebako/ui/messages'
import { NorenMessagesProvider } from './context'
import { zhCNMessages } from './zh-CN'

export function ZhCnLocaleProvider({ children }: { children: ReactNode }) {
  return (
    <MisebakoMessagesProvider messages={zhCN}>
      <NorenMessagesProvider messages={zhCNMessages}>{children}</NorenMessagesProvider>
    </MisebakoMessagesProvider>
  )
}
