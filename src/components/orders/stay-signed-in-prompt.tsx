'use client'

import type { ResellerLocale } from '@misebako/sdk/schemas'
import {
  applyRememberPreference,
  readRememberPreference,
  RememberDevicePrompt,
  saveRememberPreference,
  type RememberPreference,
} from '@misebako/ui/remember-device'
import { localizedNorenError, norenMessages } from '@/i18n'

const STAY_SIGNED_IN_KEY = 'noren:stay-signed-in-prompt'

export type StaySignedInPreference = RememberPreference

export function readNorenStaySignedInPreference(): StaySignedInPreference {
  return readRememberPreference(STAY_SIGNED_IN_KEY)
}

export function saveNorenStaySignedInPreference(preference: 'always' | 'never'): void {
  saveRememberPreference(STAY_SIGNED_IN_KEY, preference)
}

async function rememberSession(): Promise<void> {
  const res = await fetch('/api/auth/remember', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
  })
  const payload = (await res.json().catch(() => ({}))) as { code?: string }
  if (!res.ok) {
    throw new Error(payload.code ?? '')
  }
}

export async function applyNorenStaySignedInPreference(): Promise<'prompt' | 'done'> {
  return applyRememberPreference(STAY_SIGNED_IN_KEY, rememberSession)
}

export function StaySignedInPrompt({
  locale,
  onDone,
  showHeader = true,
  headingOrder = 2,
}: {
  locale: ResellerLocale
  onDone: () => void | Promise<void>
  showHeader?: boolean
  headingOrder?: 1 | 2
}) {
  const fallbackError = norenMessages[locale].account.actionError
  return (
    <RememberDevicePrompt
      storageKey={STAY_SIGNED_IN_KEY}
      onRemember={rememberSession}
      onDone={onDone}
      showHeader={showHeader}
      headingOrder={headingOrder}
      headingSize={headingOrder === 1 ? 'h3' : 'h4'}
      formatError={cause => {
        const code = cause instanceof Error && cause.message ? cause.message : 'upstream_unreachable'
        return localizedNorenError(locale, code, fallbackError)
      }}
    />
  )
}
