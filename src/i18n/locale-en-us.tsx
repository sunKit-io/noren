'use client'

import type { ReactNode } from 'react'
import { enUS } from '@misebako/i18n/en-US'
import { MisebakoMessagesProvider } from '@misebako/ui/messages'
import { NorenMessagesProvider } from './context'
import { enUSMessages } from './en-US'

export function EnUsLocaleProvider({ children }: { children: ReactNode }) {
  return (
    <MisebakoMessagesProvider messages={enUS}>
      <NorenMessagesProvider messages={enUSMessages}>{children}</NorenMessagesProvider>
    </MisebakoMessagesProvider>
  )
}
