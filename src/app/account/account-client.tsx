'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useMemo, useState } from 'react'
import {
  ActionIcon,
  Alert,
  Anchor,
  Badge,
  Button,
  CopyButton,
  DataList,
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
import { formatPrice } from '@misebako/sdk/money'
import type {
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
import { PhoneVerifyModal } from '@misebako/ui/phone-verify-modal'
import { Check, Copy, Laptop, LogOut, RefreshCw, Trash2 } from 'lucide-react'
import { useBuyer } from '@/components/orders/buyer-provider'
import { OtpSigninCard } from '@/components/orders/otp-signin-card'
import { useGrantExchange } from '@/components/orders/use-grant-exchange'
import { localizedNorenError, norenMessages } from '@/i18n'
import { forgetRecentOrders, readRecentOrders, type RecentOrderEntry } from '@/shared/recent-orders'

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
  const [verifyEmailPurpose, setVerifyEmailPurpose] = useState<'profile' | 'phone' | null>(null)
  const [profileOverride, setProfileOverride] = useState<ResellerBuyerDisplayProfile | null>(null)
  const [recentOrders, setRecentOrders] = useState<RecentOrderEntry[]>([])

  const displayProfile = profileOverride ?? session?.profile ?? null
  const phoneVerified = Boolean(session?.phone?.verified)
  const phoneMask = session?.phone?.mask ?? null
  const showPhoneCard = Boolean(session && (session.smsEnabled || phoneVerified))

  useEffect(() => {
    setProfileOverride(null)
  }, [session?.email, session?.profile?.customName, session?.profile?.label])

  useEffect(() => {
    setRecentOrders(readRecentOrders())
  }, [session?.email])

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
            <Paper component="article" withBorder radius="md" p={{ base: 'md', sm: 'lg' }}>
              <Stack gap="xs">
                <Group justify="space-between" gap="sm">
                  <Text size="sm" fw={500}>{t.walletBalanceLabel}</Text>
                  <Badge variant="default" size="sm">{session.currency}</Badge>
                </Group>
                <Text fz="h2" fw={700} lh={1.2}>
                  {formatPrice(BigInt(session.walletAvailableMinor), session.currency, locale)}
                </Text>
                <Text size="xs" c="dimmed">{t.walletManageHint}</Text>
              </Stack>
            </Paper>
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

          {recentOrders.length > 0 && (
            <RecentOrdersCard
              title={t.recentOrdersTitle}
              hint={t.recentOrdersHint}
              forgetLabel={t.forgetRecentOrders}
              cancelLabel={norenMessages[locale].region.back}
              copyLabel={ordT.copyOrderId}
              copiedLabel={ordT.orderIdCopied}
              entries={recentOrders}
              locale={locale}
              onForget={() => {
                forgetRecentOrders()
                setRecentOrders([])
              }}
            />
          )}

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
            title={verifyEmailPurpose === 'profile' ? profileCopy.verifyEmailTitle : pCopy.verifyEmailTitle}
            centered
            closeButtonProps={{ 'aria-label': norenMessages[locale].nav.close }}
          >
            <OtpSigninCard
              locale={locale}
              store={store}
              embedded
              title=""
              subtitle={verifyEmailPurpose === 'profile' ? profileCopy.verifyEmailSubtitle : pCopy.verifyEmailSubtitle}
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

function RecentOrdersCard({
  title,
  hint,
  forgetLabel,
  cancelLabel,
  copyLabel,
  copiedLabel,
  entries,
  locale,
  onForget,
}: {
  title: string
  hint: string
  forgetLabel: string
  cancelLabel: string
  copyLabel: string
  copiedLabel: string
  entries: RecentOrderEntry[]
  locale: ResellerLocale
  onForget: () => void
}) {
  const [confirmForget, setConfirmForget] = useState(false)

  return (
    <Paper withBorder radius="md" p="lg">
      <Stack gap="sm">
        <Group justify="space-between" align="flex-start" wrap="wrap" gap="xs">
          <Stack gap={2}>
            <Title order={2} size="h4">{title}</Title>
            <Text size="xs" c="dimmed">{hint}</Text>
          </Stack>
          {confirmForget ? (
            <Group gap="xs">
              <Button size="xs" variant="default" onClick={() => setConfirmForget(false)}>
                {cancelLabel}
              </Button>
              <Button
                size="xs"
                color="red"
                onClick={() => {
                  setConfirmForget(false)
                  onForget()
                }}
              >
                {forgetLabel}
              </Button>
            </Group>
          ) : (
            <Button
              size="xs"
              variant="subtle"
              color="red"
              leftSection={<Trash2 size={14} aria-hidden />}
              onClick={() => setConfirmForget(true)}
            >
              {forgetLabel}
            </Button>
          )}
        </Group>

        <DataList withDivider>
          {entries.map(entry => (
            <DataList.Item key={entry.id}>
              <DataList.ItemLabel>
                <Anchor component={Link} href={`/orders/${encodeURIComponent(entry.id)}`} size="sm" fw={600}>
                  {entry.id}
                </Anchor>
                <Text size="xs" c="dimmed">
                  <time dateTime={entry.createdAt} suppressHydrationWarning>
                    {new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(
                      new Date(entry.createdAt),
                    )}
                  </time>
                </Text>
              </DataList.ItemLabel>
              <DataList.ItemValue>
                <CopyButton value={entry.id}>
                  {({ copied, copy }) => (
                    <Button
                      size="xs"
                      variant={copied ? 'filled' : 'default'}
                      color={copied ? 'teal' : undefined}
                      leftSection={copied ? <Check size={13} aria-hidden /> : <Copy size={13} aria-hidden />}
                      onClick={copy}
                    >
                      {copied ? copiedLabel : copyLabel}
                    </Button>
                  )}
                </CopyButton>
              </DataList.ItemValue>
            </DataList.Item>
          ))}
        </DataList>
      </Stack>
    </Paper>
  )
}
