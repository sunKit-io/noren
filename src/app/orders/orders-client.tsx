'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  Alert,
  Badge,
  Button,
  CloseButton,
  CopyButton,
  DataList,
  Group,
  Loader,
  Paper,
  Stack,
  Text,
  TextInput,
  Title,
} from '@mantine/core'
import { formatPrice } from '@misebako/sdk/money'
import type {
  ResellerBuyerOrdersResponse,
  ResellerLocale,
  ResellerPublicInfo,
} from '@misebako/sdk/schemas'
import { EmptyStatePanel } from '@misebako/ui/catalog'
import { LocalTime } from '@misebako/ui/local-time'
import { BookOpen, Check, Copy, LogOut, RefreshCw, Search, Trash2 } from 'lucide-react'
import { OrderHistoryTable } from '@/components/orders/order-history-table'
import { useBuyer } from '@/components/orders/buyer-provider'
import { OtpSigninCard } from '@/components/orders/otp-signin-card'
import { useGrantExchange } from '@/components/orders/use-grant-exchange'
import { localizedNorenError, norenMessages } from '@/i18n'
import { forgetRecentOrders, readRecentOrders, rememberRecentOrders, type RecentOrderEntry } from '@/shared/recent-orders'
import { awaitingPayment, orderHistoryGroups, type StatusFilter } from '@/shared/order-history'

export function OrdersClient({
  locale,
  store,
  initialOrders,
  initialGrant,
  cartCheckoutId,
  initialOrderId,
  initialSearchOrderId,
}: {
  locale: ResellerLocale
  store: ResellerPublicInfo | null
  initialOrders: ResellerBuyerOrdersResponse | null
  initialGrant: string | null
  cartCheckoutId: string | null
  initialOrderId: string | null
  initialSearchOrderId: string | null
}) {
  const router = useRouter()
  const t = norenMessages[locale].orders

  const { exchanging, exchangeError } = useGrantExchange({
    initialGrant,
    cartCheckoutId,
    errorFallback: t.exchangeFailed,
    replacePath: initialGrant && initialOrderId
      ? `/orders/${encodeURIComponent(initialOrderId)}`
      : '/orders',
  })

  const [ordersData, setOrdersData] = useState<ResellerBuyerOrdersResponse | null>(initialOrders)
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [searchInput, setSearchInput] = useState(initialSearchOrderId ?? '')
  const [activeSearchOrderId, setActiveSearchOrderId] = useState<string | null>(initialSearchOrderId)
  const [searching, setSearching] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [signingOut, setSigningOut] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [recentOrders, setRecentOrders] = useState<RecentOrderEntry[]>([])
  const [confirmForget, setConfirmForget] = useState(false)
  const { signOut } = useBuyer()

  useEffect(() => {
    setOrdersData(initialOrders)
  }, [initialOrders])

  useEffect(() => {
    if (ordersData?.orders.length) {
      rememberRecentOrders(ordersData.orders)
    }
    setRecentOrders(readRecentOrders())
  }, [ordersData])

  const fetchOrders = useCallback(async (orderIdQuery: string | null, signal?: AbortSignal) => {
    const qs = new URLSearchParams({ locale })
    if (orderIdQuery) qs.set('orderId', orderIdQuery)
    try {
      const res = await fetch(`/api/orders?${qs}`, { method: 'GET', cache: 'no-store', signal })
      if (res.status === 401) {
        router.refresh()
        return
      }
      const payload = await res.json().catch(() => null) as (ResellerBuyerOrdersResponse & { code?: string }) | null
      if (signal?.aborted) return
      if (!res.ok || !payload || !Array.isArray(payload.orders)) {
        setLoadError(localizedNorenError(locale, payload?.code, t.loadError))
        return
      }
      setLoadError(null)
      setOrdersData(payload)
    } catch {
      if (!signal?.aborted) setLoadError(localizedNorenError(locale, 'upstream_unreachable', t.loadError))
    }
  }, [router, locale, t.loadError])

  const hasOpenOrders = useMemo(
    () => Boolean(ordersData?.pendingCheckouts?.length || ordersData?.checkoutHistory?.some(awaitingPayment) ||
      ordersData?.orders.some(o => o.status === 'PENDING' || o.status === 'WAITING' || o.refundState === 'REQUESTED')),
    [ordersData],
  )

  const signedIn = ordersData !== null
  useEffect(() => {
    if (!signedIn || signingOut || searching || refreshing) return
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    let loading = false
    function schedule() {
      if (hasOpenOrders && !document.hidden && !controller.signal.aborted) timer = setTimeout(poll, 3000)
    }
    async function poll() {
      if (loading || document.hidden) return
      loading = true
      await fetchOrders(activeSearchOrderId, controller.signal)
      loading = false
      schedule()
    }
    function visibilityChanged() {
      clearTimeout(timer)
      if (!document.hidden) void poll()
    }
    schedule()
    document.addEventListener('visibilitychange', visibilityChanged)
    return () => {
      controller.abort()
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', visibilityChanged)
    }
  }, [signedIn, hasOpenOrders, signingOut, searching, refreshing, activeSearchOrderId, fetchOrders])

  async function handleRefresh() {
    if (refreshing || searching || signingOut) return
    setRefreshing(true)
    try {
      await fetchOrders(activeSearchOrderId)
    } finally {
      setRefreshing(false)
    }
  }

  async function handleSearchSubmit(event: FormEvent) {
    event.preventDefault()
    if (searching || refreshing || signingOut) return
    const trimmed = searchInput.trim() || null
    setSearching(true)
    setStatusFilter('all')
    setActiveSearchOrderId(trimmed)
    try {
      await fetchOrders(trimmed)
      const nextUrl = trimmed ? `/orders?orderId=${encodeURIComponent(trimmed)}` : '/orders'
      window.history.replaceState(null, '', nextUrl)
    } finally {
      setSearching(false)
    }
  }

  async function handleResetSearch() {
    setSearchInput('')
    setActiveSearchOrderId(null)
    setSearching(true)
    try {
      await fetchOrders(null)
      window.history.replaceState(null, '', '/orders')
    } finally {
      setSearching(false)
    }
  }

  async function handleSignOut() {
    setSigningOut(true)
    setLoadError(null)
    try {
      const res = await signOut({ scope: 'current' })
      if (!res.ok) {
        setLoadError(localizedNorenError(locale, res.code, t.actionError))
        return
      }
      setOrdersData(null)
    } finally {
      setSigningOut(false)
    }
  }

  const groups = useMemo(() => ordersData ? orderHistoryGroups(ordersData, statusFilter) : [], [ordersData, statusFilter])
  const filters: { value: StatusFilter; label: string }[] = [
    { value: 'all', label: t.allStatuses },
    { value: 'awaiting', label: t.awaitingPayment },
    { value: 'open', label: t.openStatuses },
    { value: 'DELIVERED', label: t.statusLabel.DELIVERED },
    { value: 'RELEASED', label: t.statusLabel.RELEASED },
    { value: 'REFUNDED', label: t.statusLabel.REFUNDED },
  ]

  return (
    <Stack gap="lg">
      <Group justify="space-between" align="center" wrap="wrap">
        <Title order={1}>{t.title}</Title>

        {ordersData && (
          <Group gap="sm">
            <Text size="sm" c="dimmed">
              {t.signedInAs}: <strong>{ordersData.email}</strong>
            </Text>
            <Button size="xs" variant="default" leftSection={<RefreshCw size={14} aria-hidden />}
              loading={refreshing} disabled={searching || signingOut} onClick={handleRefresh}>
              {norenMessages[locale].account.refresh}
            </Button>
            <Button
              variant="default"
              size="xs"
              leftSection={<LogOut size={14} aria-hidden />}
              loading={signingOut}
              disabled={searching || refreshing}
              onClick={handleSignOut}
            >
              {t.signOut}
            </Button>
          </Group>
        )}
      </Group>

      {exchanging ? (
        <Paper withBorder radius="md" p="xl" maw={480} mx="auto">
          <Group justify="center" gap="sm">
            <Loader size="sm" />
            <Text size="sm">{t.exchangingGrant}</Text>
          </Group>
        </Paper>
      ) : ordersData ? (
        <Stack gap="md">
          {ordersData.walletAvailableMinor !== null && (
            <Paper component="article" withBorder radius="md" p={{ base: 'md', sm: 'lg' }}>
              <Stack gap="xs">
                <Group justify="space-between" gap="sm">
                  <Text size="sm" fw={500}>{t.walletBalanceLabel}</Text>
                  <Badge variant="default" size="sm">{ordersData.currency}</Badge>
                </Group>
                <Text fz="h2" fw={700} lh={1.2}>
                  {formatPrice(BigInt(ordersData.walletAvailableMinor), ordersData.currency, locale)}
                </Text>
              </Stack>
            </Paper>
          )}

          <form onSubmit={handleSearchSubmit}>
            <Group align="end" gap="xs" wrap="wrap">
              <TextInput
                label={ordersData.orderGroups ? t.searchLabel : t.itemId}
                description={ordersData.orderGroups ? t.searchBothHint : t.searchOrderHint}
                placeholder={ordersData.orderGroups ? '#ABCD1234' : t.searchOrderPlaceholder}
                leftSection={<Search size={15} aria-hidden />}
                rightSection={
                  searchInput ? (
                    <CloseButton
                      disabled={searching || refreshing || signingOut}
                      onClick={() => {
                        if (activeSearchOrderId) {
                          void handleResetSearch()
                        } else {
                          setSearchInput('')
                        }
                      }}
                      aria-label={t.clearSearch}
                    />
                  ) : null
                }
                value={searchInput}
                onChange={e => setSearchInput(e.currentTarget.value)}
                flex="1 1 260px"
                maw={420}
              />
              <Button type="submit" variant="default" loading={searching} disabled={refreshing || signingOut}>
                {t.searchOrderAction}
              </Button>
              {activeSearchOrderId && !searchInput && (
                <Button type="button" variant="subtle" onClick={handleResetSearch} disabled={searching || refreshing || signingOut}>
                  {t.clearSearch}
                </Button>
              )}
            </Group>
          </form>

          {hasOpenOrders && (
            <Group gap={6} role="status">
              <Loader size={12} aria-hidden="true" />
              <Text size="xs" c="dimmed">{t.pollingLiveLabel}</Text>
            </Group>
          )}

          {loadError && (
            <Alert color="red" variant="light" role="alert">
              <Group justify="space-between" align="center" gap="sm" wrap="wrap">
                <Text size="sm">{loadError}</Text>
                <Button size="xs" variant="default" onClick={handleRefresh} loading={refreshing} disabled={searching || signingOut}>
                  {t.retryLoad}
                </Button>
              </Group>
            </Alert>
          )}

          {ordersData.orders.length === 0 && !ordersData.pendingCheckouts?.length && !ordersData.checkoutHistory?.length && !activeSearchOrderId ? (
              <EmptyStatePanel
                icon={<BookOpen aria-hidden="true" />}
                title={t.emptyOrders}
                description={t.emptyOrdersHint}
                actions={
                  <Button component={Link} href="/products" variant="default">
                    {t.browse}
                  </Button>
                }
              />
          ) : (
            <Stack gap="sm">
              <Group gap={4} role="group" aria-label={t.filterLabel}>
                {filters.map(filter => (
                  <Button key={filter.value} size="xs" variant={statusFilter === filter.value ? 'light' : 'subtle'}
                    aria-pressed={statusFilter === filter.value} onClick={() => setStatusFilter(filter.value)}>
                    {filter.label}
                  </Button>
                ))}
              </Group>

              {groups.length === 0 ? (
                <EmptyStatePanel
                  icon={<BookOpen aria-hidden="true" />}
                  title={activeSearchOrderId ? t.noOrdersMatchFor(activeSearchOrderId) : t.noOrdersMatch}
                  actions={
                    <Button
                      variant="default"
                      onClick={() => {
                        setStatusFilter('all')
                        if (activeSearchOrderId) void handleResetSearch()
                      }}
                    >
                      {t.clearFilter}
                    </Button>
                  }
                />
              ) : <OrderHistoryTable key={activeSearchOrderId} groups={groups} locale={locale} expandMatches={!!activeSearchOrderId} />}
            </Stack>
          )}
        </Stack>
      ) : (
        <Stack gap="lg">
          {exchangeError && (
            <Alert color="orange" variant="light">
              {exchangeError}
            </Alert>
          )}
          <OtpSigninCard locale={locale} store={store} />
          {recentOrders.length > 0 && (
            <Paper withBorder radius="md" p="lg" maw={480} mx="auto" w="100%">
              <Stack gap="sm">
                <Group justify="space-between" align="flex-start" wrap="wrap" gap="xs">
                  <Stack gap={2}>
                    <Title order={2} size="h4">{t.recentOnDeviceTitle}</Title>
                    <Text size="xs" c="dimmed">{t.recentOnDeviceHint}</Text>
                  </Stack>
                  {confirmForget ? (
                    <Group gap="xs">
                      <Button size="xs" variant="default" onClick={() => setConfirmForget(false)}>
                        {norenMessages[locale].region.back}
                      </Button>
                      <Button
                        size="xs"
                        color="red"
                        onClick={() => {
                          setConfirmForget(false)
                          forgetRecentOrders()
                          setRecentOrders([])
                        }}
                      >
                        {t.forgetDeviceOrders}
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
                      {t.forgetDeviceOrders}
                    </Button>
                  )}
                </Group>
                <DataList withDivider>
                  {recentOrders.slice(0, 8).map(entry => (
                    <DataList.Item key={entry.id}>
                      <DataList.ItemLabel>
                        <Text size="sm" fw={600}>{entry.id}</Text>
                        <Text size="xs" c="dimmed">
                          <LocalTime iso={entry.createdAt} locale={locale} />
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
                              {copied ? t.orderIdCopied : t.copyOrderId}
                            </Button>
                          )}
                        </CopyButton>
                      </DataList.ItemValue>
                    </DataList.Item>
                  ))}
                </DataList>
              </Stack>
            </Paper>
          )}
        </Stack>
      )}
    </Stack>
  )
}
