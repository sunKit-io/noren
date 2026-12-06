'use client'

import { useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Paper, Stack, Text, Title } from '@mantine/core'
import type {
  PublicBotCheck,
  ResellerLocale,
  ResellerPublicInfo,
} from '@misebako/sdk/schemas'
import {
  EmailCodeSignIn,
  type EmailSignInStartResult,
  type EmailSignInVerifyResult,
} from '@misebako/ui/email-code-sign-in'
import { useBuyer } from '@/components/orders/buyer-provider'
import { StaySignedInPrompt, applyNorenStaySignedInPreference } from '@/components/orders/stay-signed-in-prompt'
import { localizedNorenError, norenMessages } from '@/i18n'

interface OtpSigninCardProps {
  locale: ResellerLocale
  store?: Pick<ResellerPublicInfo, 'id' | 'botCheck'> | null
  resellerId?: string
  botCheck?: PublicBotCheck
  nextPath?: string | null
  onVerified?: () => void
  embedded?: boolean
  title?: string
  subtitle?: string
  headingOrder?: 1 | 2
}

function sanitizeNextPath(candidate?: string | null): string | null {
  if (!candidate) return null
  if (!candidate.startsWith('/') || candidate.startsWith('//') || candidate.includes('\\')) return null
  return candidate
}

function resolveGrantReturnPath(candidate?: string | null): string {
  const safe = sanitizeNextPath(candidate)
  if (safe && /^\/(?:account|orders(?:\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})?)$/i.test(safe)) {
    return safe
  }
  if (typeof window !== 'undefined') {
    const current = window.location.pathname
    if (/^\/(?:account|orders(?:\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})?)$/i.test(current)) {
      return current
    }
  }
  return '/orders'
}

export function OtpSigninCard({
  locale,
  store,
  resellerId,
  botCheck,
  nextPath,
  onVerified,
  embedded = false,
  title,
  subtitle,
  headingOrder = 2,
}: OtpSigninCardProps) {
  const router = useRouter()
  const { refresh, broadcastAuth } = useBuyer()
  const [promptRemember, setPromptRemember] = useState(false)
  const t = norenMessages[locale].orders
  const botLabels = norenMessages[locale].botCheck

  const resolvedBotCheck = useMemo<PublicBotCheck>(
    () => botCheck ?? store?.botCheck ?? { enabled: false },
    [botCheck, store],
  )
  const resolvedResellerId = store?.id ?? resellerId
  const safeNext = sanitizeNextPath(nextPath)

  async function post<T>(path: string, body: object): Promise<T> {
    let res: Response
    try {
      res = await fetch(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
    } catch {
      throw { code: 'upstream_unreachable' }
    }
    const payload = await res.json().catch(() => ({})) as T & { code?: string }
    if (!res.ok) throw { code: payload.code ?? 'upstream_unreachable' }
    return payload
  }

  async function sendCode(input: { email: string; botCheckToken?: string }): Promise<EmailSignInStartResult> {
    const payload = await post<{ method?: 'email' | 'main_auth'; authorizeUrl?: string }>('/api/auth/send-code', {
      ...(resolvedResellerId ? { resellerId: resolvedResellerId } : {}),
      email: input.email,
      ...(input.botCheckToken ? { botCheckToken: input.botCheckToken } : {}),
      locale,
      nextPath: resolveGrantReturnPath(safeNext),
    })
    // Accounts with a password, passkey or authenticator finish on the main store.
    if (payload.method === 'main_auth' && payload.authorizeUrl) return { kind: 'redirect', href: payload.authorizeUrl }
    return { kind: 'code' }
  }

  async function verifyCode(input: { email: string; code: string }): Promise<EmailSignInVerifyResult> {
    await post('/api/auth/verify-code', {
      ...(resolvedResellerId ? { resellerId: resolvedResellerId } : {}),
      email: input.email,
      code: input.code,
      locale,
    })
    return { kind: 'signed_in' }
  }

  async function finalizeSignIn() {
    await refresh()
    broadcastAuth('signin')
    if (onVerified) {
      onVerified()
    } else if (safeNext) {
      router.push(safeNext)
      router.refresh()
    } else {
      router.refresh()
    }
  }

  function signedIn() {
    void applyNorenStaySignedInPreference().then(nextStep => {
      if (nextStep === 'prompt') {
        setPromptRemember(true)
      } else {
        void finalizeSignIn()
      }
    })
  }

  const heading = title !== undefined ? title : t.signInTitle
  const description = subtitle !== undefined ? subtitle : t.signInSubtitle

  const content = promptRemember ? (
    <StaySignedInPrompt
      locale={locale}
      headingOrder={headingOrder}
      onDone={finalizeSignIn}
    />
  ) : (
    <Stack gap="md">
      {(heading || description) && (
        <div>
          {heading && <Title order={headingOrder} size={headingOrder === 1 ? 'h3' : 'h4'}>{heading}</Title>}
          {description && (
            <Text size="sm" c="dimmed" mt={heading ? 4 : 0}>
              {description}
            </Text>
          )}
        </div>
      )}

      <EmailCodeSignIn
        locale={locale}
        botCheck={resolvedBotCheck}
        botScene="guest"
        labels={{
          emailLabel: t.emailLabel,
          emailPlaceholder: t.emailPlaceholder,
          continue: t.continueSignIn,
          checkingEmail: t.checkingEmail,
          codeLabel: t.codeLabel,
          codeSent: () => t.codeSentToast,
          verify: t.verifyCode,
          verifying: t.verifyingCode,
          resend: t.resendCode,
          resendIn: t.resendIn,
          startOver: t.startOver,
          invalidCodeLength: t.invalidOtpLength,
          redirecting: t.accountSignInNotice,
          botCheck: botLabels,
        }}
        formatError={code => code === 'bot_check_required' ? t.botCheckRequired : localizedNorenError(locale, code, t.authFailed)}
        onStart={sendCode}
        onVerify={verifyCode}
        onSignedIn={signedIn}
        onRedirect={href => window.location.assign(href)}
      />
    </Stack>
  )

  if (embedded) return content

  return (
    <Paper withBorder radius="md" p="lg" maw={480} mx="auto">
      {content}
    </Paper>
  )
}
