'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useMemo, useState } from 'react'
import {
  ActionIcon,
  Alert,
  Badge,
  Button,
  Divider,
  EmptyState,
  Flex,
  Group,
  Loader,
  Modal,
  Paper,
  Stack,
  Text,
  ThemeIcon,
  Title,
  Tooltip,
} from '@mantine/core'
import { emailLocalPart, personName } from '@misebako/sdk/person-name'
import { PersonName } from '@misebako/ui/person-name'
import { NotificationSettings } from '@misebako/ui/notification-settings'
import type {
  ResellerBuyerNotificationSettingsResponse,
  PublicBotCheck,
  ResellerBuyerDisplayProfile,
  ResellerBuyerProfileResponse,
  ResellerBuyerProfileUpdateResponse,
  ResellerLocale,
  ResellerPhoneConfigResponse,
  ResellerPhoneSendInput,
  ResellerPhoneSendResponse,
  ResellerPhoneVerifyInput,
  ResellerPhoneVerifyResponse,
  ResellerPublicInfo,
} from '@misebako/sdk/schemas'
import { AccountProfileCard } from '@misebako/ui/account-profile-card'
import { WalletBalanceCard } from '@misebako/ui/wallet-balance-card'
import { PhoneVerifyModal } from '@misebako/ui/phone-verify-modal'
import { Laptop, LogOut, RefreshCw } from 'lucide-react'
import { useBuyer } from '@/components/orders/buyer-provider'
import { OtpSigninCard } from '@/components/orders/otp-signin-card'
import { useGrantExchange } from '@/components/orders/use-grant-exchange'
import { localizedNorenError, norenMessages } from '@/i18n'

class NorenApiError extends Error {
  readonly code: string
  constructor(code: string) {
    super(code)
    this.code = code
  }
}

async function fetchNorenJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { cache: 'no-store', ...init })
  const payload = (await res.json().catch(() => ({}))) as { code?: string }
  if (!res.ok) {
    throw new NorenApiError(payload.code ?? 'network')
  }
  return payload as T
}

export function AccountClient({
  locale,
  store,
  initialSession,
  initialGrant = null,
  nextPath,
}: {
  locale: ResellerLocale
  store: ResellerPublicInfo | null
  initialSession: ResellerBuyerProfileResponse | null
  initialGrant?: string | null
  nextPath?: string | null
}) {
  const router = useRouter()
  const { session: liveSession, refresh, signOut } = useBuyer()
  const session = liveSession ?? initialSession
  const t = norenMessages[locale].account
  const ordT = norenMessages[locale].orders
  const profileCopy = norenMessages[locale].profile
  const pCopy = norenMessages[locale].phone
  const botLabels = norenMessages[locale].botCheck
  const phoneLabels = { ...pCopy, changeNumber: pCopy.changeNumber, close: norenMessages[locale].nav.close, botCheck: botLabels }

  const { exchanging, exchangeError } = useGrantExchange({
    initialGrant,
    errorFallback: ordT.exchangeFailed,
    replacePath: '/account',
  })

  const resolvedBotCheck = useMemo<PublicBotCheck>(() => store?.botCheck ?? { enabled: false }, [store])

  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [confirmRevokeId, setConfirmRevokeId] = useState('')
  const [confirmRevokeOthers, setConfirmRevokeOthers] = useState(false)
  const [revokeAllOpen, setRevokeAllOpen] = useState(false)
  const [revokeAllError, setRevokeAllError] = useState<string | null>(null)
  const [phoneModalMode, setPhoneModalMode] = useState<'bind' | 'rebind' | null>(null)
  const [verifyEmailPurpose, setVerifyEmailPurpose] = useState<'profile' | 'phone' | 'notifications' | null>(null)
  const [profileOverride, setProfileOverride] = useState<ResellerBuyerDisplayProfile | null>(null)

  const verificationCopy = norenMessages[locale][verifyEmailPurpose ?? 'profile']
  const displayProfile = profileOverride ?? session?.profile ?? null
  const phoneVerified = Boolean(session?.phone?.verified)
  const phoneMask = session?.phone?.mask ?? null
  const showPhoneCard = Boolean(session && (session.smsEnabled || phoneVerified))

  useEffect(() => {
    setProfileOverride(null)
  }, [session?.email, session?.profile?.customName, session?.profile?.label])

  const formatDate = (iso: string) => (
    <time dateTime={iso} suppressHydrationWarning>
      {new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso))}
    </time>
  )

  async function handleRefresh() {
    if (busy) return
    setBusy(true)
    setNotice(null)
    setActionError(null)
    try {
      const ok = await refresh()
      if (!ok) {
        setActionError(t.actionError)
      }
    } finally {
      setBusy(false)
    }
  }

  async function handleRevokeOne(sessionId: string) {
    if (busy) return
    setBusy(true)
    setNotice(null)
    setActionError(null)
    try {
      const res = await signOut({ scope: 'one', sessionId })
      if (!res.ok) {
        setActionError(localizedNorenError(locale, res.code, t.actionError))
        return
      }
      setConfirmRevokeId('')
      if (!res.data.signedOut) {
        setNotice(t.revokedOne)
      }
    } finally {
      setBusy(false)
    }
  }

  async function handleRevokeOthers() {
    if (busy) return
    setBusy(true)
    setNotice(null)
    setActionError(null)
    try {
      const res = await signOut({ scope: 'others' })
      if (!res.ok) {
        setActionError(localizedNorenError(locale, res.code, t.actionError))
        return
      }
      setConfirmRevokeOthers(false)
      setNotice(t.revokedOthers(res.data.revokedCount))
    } finally {
      setBusy(false)
    }
  }

  async function handleRevokeAll() {
    if (busy) return
    setBusy(true)
    setNotice(null)
    setRevokeAllError(null)
    try {
      const res = await signOut({ scope: 'all' })
      if (!res.ok) {
        setRevokeAllError(localizedNorenError(locale, res.code, t.actionError))
        return
      }
      setRevokeAllOpen(false)
    } finally {
      setBusy(false)
    }
  }

  async function handleSaveProfileName(name: string) {
    setNotice(null)
    setActionError(null)
    try {
      const result = await fetchNorenJson<ResellerBuyerProfileUpdateResponse>('/api/auth/profile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      })
      setProfileOverride(result.profile)
      setNotice(profileCopy.saved)
      await refresh()
      router.refresh()
    } catch (err) {
      const code = err instanceof NorenApiError ? err.code : 'network'
      setActionError(localizedNorenError(locale, code, profileCopy.failedFallback))
    }
  }

  return (
    <Stack gap="lg" maw={session ? '54rem' : 760} mx={session ? undefined : 'auto'}>
      {exchanging ? (
        <Paper withBorder radius="md" p="xl">
          <Group gap="sm" justify="center" role="status">
            <Loader size="sm" />
            <Text size="sm" c="dimmed">{ordT.exchangingGrant}</Text>
          </Group>
        </Paper>
      ) : !session ? (
        <Stack gap="lg">
          {exchangeError && (
            <Alert color="red" variant="light" role="alert" maw={480} mx="auto" w="100%">
              {exchangeError}
            </Alert>
          )}
          <OtpSigninCard
            locale={locale}
            store={store}
            nextPath={nextPath ?? '/account'}
            headingOrder={1}
            title={store ? t.welcome(store.name) : t.signInTitle}
            subtitle={t.signInSubtitle}
          />
        </Stack>
      ) : (
        <Stack gap="lg">
          <Stack gap={2} miw={0}>
            <Title order={1}>{t.title}</Title>
            <PersonName
              layout="inline"
              name={personName({ email: session.email, name: displayProfile?.customName ?? null }, 'self')}
              badge={<Badge variant="light" color={session.hasMainAccount ? 'blue' : 'gray'} size="sm">
                {session.hasMainAccount ? t.mainAccountLinked : t.guestOnlyBadge}
              </Badge>}
            />
          </Stack>

          {notice && (
            <Alert color="teal" variant="light" role="status">
              {notice}
            </Alert>
          )}

          {actionError && (
            <Alert color="red" variant="light" role="alert">
              <Group justify="space-between" align="center" gap="sm" wrap="wrap">
                <Text size="sm">{actionError}</Text>
                <Button size="xs" variant="default" disabled={busy} onClick={() => void handleRefresh()}>
                  {t.refresh}
                </Button>
              </Group>
            </Alert>
          )}

          {session.walletAvailableMinor !== null && (
            <WalletBalanceCard currency={session.currency} available={session.walletAvailableMinor} locale={locale}
              labels={{ balance: t.walletBalanceLabel, available: t.walletBalanceLabel, held: '' }}>
              <Text size="xs" c="dimmed">{t.walletManageHint}</Text>
            </WalletBalanceCard>
          )}

          <AccountProfileCard
            currentName={displayProfile?.customName ?? null}
            fallbackLabel={emailLocalPart(session.email)}
            labels={profileCopy}
            disabled={busy}
            requireEmailVerification={!session.mailboxVerified}
            onRequestEmailVerify={() => setVerifyEmailPurpose('profile')}
            onSaveName={handleSaveProfileName}
            phone={showPhoneCard ? {
              verified: phoneVerified,
              mask: phoneMask,
              labels: pCopy,
              requireEmailVerification: !session.mailboxVerified,
              onRequestEmailVerify: () => setVerifyEmailPurpose('phone'),
              onAction: () => setPhoneModalMode(phoneVerified ? 'rebind' : 'bind'),
            } : null}
          />

          <BuyerNotifications
            key={session.email}
            session={session}
            locale={locale}
            disabled={busy}
            onVerify={() => setVerifyEmailPurpose('notifications')}
          />

          <Group gap="sm" mt="xs">
            <Text size="xs" fw={600} tt="uppercase" c="dimmed" style={{ letterSpacing: '0.06em' }}>
              {t.securitySection}
            </Text>
            <Divider flex={1} />
          </Group>

          <Paper withBorder radius="md" p={{ base: 'md', sm: 'lg' }}>
            <Stack gap="md">
              <Group justify="space-between" align="flex-start" wrap="wrap" gap="xs">
                <Stack gap={2}>
                  <Group gap="xs">
                    <Title order={2} size="h4">{t.sessionsTitle}</Title>
                    <Badge variant="light" color="gray" size="sm">{session.sessions.length}</Badge>
                  </Group>
                  <Text size="xs" c="dimmed">{t.sessionsSubtitle}</Text>
                </Stack>
                <Group gap="xs">
                  {session.sessions.length > 1 && (
                    confirmRevokeOthers ? (
                      <>
                        <Button size="xs" variant="default" disabled={busy} onClick={() => setConfirmRevokeOthers(false)}>
                          {norenMessages[locale].region.back}
                        </Button>
                        <Button size="xs" color="red" loading={busy} onClick={() => void handleRevokeOthers()}>
                          {t.revokeOthersConfirm}
                        </Button>
                      </>
                    ) : (
                      <Button
                        size="xs"
                        variant="light"
                        color="red"
                        disabled={busy}
                        onClick={() => setConfirmRevokeOthers(true)}
                      >
                        {t.revokeOthers}
                      </Button>
                    )
                  )}
                  <Tooltip label={t.refresh}>
                    <ActionIcon
                      variant="default"
                      size="md"
                      aria-label={t.refresh}
                      disabled={busy}
                      onClick={() => void handleRefresh()}
                    >
                      <RefreshCw size={15} aria-hidden />
                    </ActionIcon>
                  </Tooltip>
                </Group>
              </Group>

              {session.sessions.length === 0 ? (
                <EmptyState icon={<Laptop aria-hidden />} title={t.sessionsEmpty} description={t.sessionsEmptyHint}>
                  <EmptyState.Actions>
                    <Button size="xs" variant="default" disabled={busy} onClick={() => void handleRefresh()}>
                      {t.refresh}
                    </Button>
                  </EmptyState.Actions>
                </EmptyState>
              ) : (
                <Stack gap="xs">
                  {session.sessions.map(item => (
                    <Paper key={item.id} withBorder radius="md" p="sm" role="group" aria-label={item.current ? t.currentDevice : t.otherDevice}>
                      <Group justify="space-between" align="flex-start" wrap="wrap" gap="xs">
                        <Group align="flex-start" gap="sm" wrap="nowrap" miw={0} flex={1}>
                          <ThemeIcon variant="light" color={item.current ? 'teal' : 'gray'} radius="sm" size="lg" aria-hidden>
                            <Laptop size={18} aria-hidden />
                          </ThemeIcon>
                          <Stack gap={3} miw={0}>
                            <Group gap={6} wrap="wrap">
                              <Text size="sm" fw={600}>
                                {t.otherDevice}
                              </Text>
                              {item.current && (
                                <Badge size="xs" color="teal" variant="light">
                                  {t.currentDevice}
                                </Badge>
                              )}
                            </Group>
                            <Flex columnGap="xs" rowGap={2} wrap="wrap">
                              <Text size="xs" c="dimmed">{t.signedInAt}: {formatDate(item.createdAt)}</Text>
                              <Text size="xs" c="dimmed">{t.expiresAt}: {formatDate(item.expiresAt)}</Text>
                            </Flex>
                          </Stack>
                        </Group>
                        <Group gap={6}>
                          {confirmRevokeId === item.id ? (
                            <>
                              <Button size="xs" variant="default" disabled={busy} onClick={() => setConfirmRevokeId('')}>
                                {norenMessages[locale].region.back}
                              </Button>
                              <Button size="xs" color="red" loading={busy} onClick={() => void handleRevokeOne(item.id)}>
                                {t.revokeConfirm}
                              </Button>
                            </>
                          ) : (
                            <Button
                              size="xs"
                              variant="subtle"
                              color={item.current ? 'red' : 'gray'}
                              disabled={busy}
                              leftSection={<LogOut size={14} aria-hidden />}
                              onClick={() => setConfirmRevokeId(item.id)}
                            >
                              {t.revoke}
                            </Button>
                          )}
                        </Group>
                      </Group>
                    </Paper>
                  ))}
                </Stack>
              )}

              {session.sessions.length > 0 && (
                <Group justify="flex-end">
                  <Button
                    size="xs"
                    variant="subtle"
                    color="red"
                    disabled={busy}
                    onClick={() => {
                      setRevokeAllError(null)
                      setRevokeAllOpen(true)
                    }}
                  >
                    {t.revokeAll}
                  </Button>
                </Group>
              )}
            </Stack>
          </Paper>

          <PhoneVerifyModal
            opened={phoneModalMode !== null}
            mode={phoneModalMode ?? 'bind'}
            locale={locale}
            botCheck={resolvedBotCheck}
            labels={phoneLabels}
            formatError={code => localizedNorenError(locale, code, pCopy.failedFallback)}
            onLoadConfig={() => fetchNorenJson<ResellerPhoneConfigResponse>('/api/auth/phone/config')}
            onSendCode={(input: ResellerPhoneSendInput) =>
              fetchNorenJson<ResellerPhoneSendResponse>('/api/auth/phone/send', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ ...input, locale }),
              })}
            onVerifyCode={(input: ResellerPhoneVerifyInput) =>
              fetchNorenJson<ResellerPhoneVerifyResponse>('/api/auth/phone/verify', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(input),
              })}
            onClose={() => setPhoneModalMode(null)}
            onVerified={res => {
              setPhoneModalMode(null)
              setNotice(res.purpose === 'rebind_new' ? pCopy.rebindSuccess : pCopy.bindSuccess)
              void refresh()
            }}
          />

          <Modal
            opened={verifyEmailPurpose !== null}
            onClose={() => setVerifyEmailPurpose(null)}
            title={verificationCopy.verifyEmailTitle}
            centered
            closeButtonProps={{ 'aria-label': norenMessages[locale].nav.close }}
          >
            <OtpSigninCard
              locale={locale}
              store={store}
              embedded
              title=""
              subtitle={verificationCopy.verifyEmailSubtitle}
              onVerified={() => {
                const purpose = verifyEmailPurpose
                setVerifyEmailPurpose(null)
                if (purpose === 'phone') {
                  setPhoneModalMode(phoneVerified ? 'rebind' : 'bind')
                }
              }}
            />
          </Modal>

          <Modal
            opened={revokeAllOpen}
            onClose={() => { if (!busy) setRevokeAllOpen(false) }}
            title={t.revokeAllTitle}
            centered
            closeButtonProps={{ 'aria-label': norenMessages[locale].nav.close, disabled: busy }}
          >
            <Stack gap="md">
              <Text size="sm" c="dimmed">{t.revokeAllHint}</Text>
              {revokeAllError && (
                <Alert color="red" variant="light" role="alert">
                  {revokeAllError}
                </Alert>
              )}
              <Group justify="flex-end" gap="xs">
                <Button variant="default" disabled={busy} onClick={() => setRevokeAllOpen(false)}>
                  {norenMessages[locale].region.back}
                </Button>
                <Button color="red" loading={busy} onClick={() => void handleRevokeAll()}>
                  {t.revokeAllConfirm}
                </Button>
              </Group>
            </Stack>
          </Modal>
        </Stack>
      )}
    </Stack>
  )
}

const notificationUrl = '/api/auth/notifications'

function BuyerNotifications({ session, locale, disabled, onVerify }: {
  session: ResellerBuyerProfileResponse
  locale: ResellerLocale
  disabled: boolean
  onVerify: () => void
}) {
  const { refresh } = useBuyer()
  const labels = norenMessages[locale].notifications
  const [settings, setSettings] = useState<ResellerBuyerNotificationSettingsResponse | null>(null)
  const [failed, setFailed] = useState(false)
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    if (!session.mailboxVerified) return
    const controller = new AbortController()
    const { signal } = controller
    fetchNorenJson<ResellerBuyerNotificationSettingsResponse>(notificationUrl, { signal })
      .then(data => {
        if (data.email !== session.email) throw new Error('session_changed')
        if (!signal.aborted) setSettings(data)
      })
      .catch(() => { if (!signal.aborted) setFailed(true) })
    return () => controller.abort()
  }, [session.email, session.mailboxVerified, retry])

  return (
    <Stack component="section" gap="md" aria-labelledby="buyer-notifications">
      <Stack gap={2}>
        <Title id="buyer-notifications" order={2} size="h4">{labels.title}</Title>
        <Text size="sm" c="dimmed">{labels.subtitle}</Text>
      </Stack>
      {session.mailboxVerified && !settings ? (
        failed ? (
          <Alert role="alert" color="red">
            <Group justify="space-between" gap="xs">
              <Text size="sm">{labels.loadFailed}</Text>
              <Button size="xs" variant="default" onClick={() => {
                setFailed(false)
                setRetry(attempt => attempt + 1)
              }}>{labels.retry}</Button>
            </Group>
          </Alert>
        ) : <Loader size="sm" role="status" aria-label={norenMessages[locale].nav.loadingPage} />
      ) : (
        <NotificationSettings
          labels={labels}
          email={session.email}
          mailEnabled={settings?.mailEnabled ?? true}
          preferences={settings?.preferences ?? {}}
          disabled={disabled}
          requireEmailVerification={!session.mailboxVerified}
          onRequestEmailVerify={onVerify}
          onChange={async (key, enabled) => {
            const result = await fetchNorenJson<ResellerBuyerNotificationSettingsResponse>(notificationUrl, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ key, enabled }),
            })
            if (!session.hasMainAccount) void refresh()
            return result.preferences
          }}
        />
      )}
    </Stack>
  )
}
