'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from 'react'
import {
  ActionIcon,
  Alert,
  Button,
  CopyButton,
  DataList,
  Group,
  Loader,
  Paper,
  Stack,
  Text,
  Title,
} from '@mantine/core'
import type {
  ResellerBuyerOrdersResponse,
  ResellerLocale,
  ResellerPublicInfo,
} from '@misebako/sdk/schemas'
import { EmptyStatePanel } from '@misebako/ui/catalog'
import { AutoRefreshToggle, editingField, orderAutoRefreshSchedule, useAutoRefresh } from '@misebako/ui/auto-refresh'
import { LocalTime } from '@misebako/ui/local-time'
import { OrderPager, OrderTabs } from '@misebako/ui/order-cards'
import { OrderSearch, OrderSearchSummary } from '@misebako/ui/order-search'
import { BookOpen, Check, Copy, RefreshCw, Trash2 } from 'lucide-react'
import { OrderHistoryTable } from '@/components/orders/order-history-table'
import { OtpSigninCard } from '@/components/orders/otp-signin-card'
import { useGrantExchange } from '@/components/orders/use-grant-exchange'
import { localizedNorenError, norenMessages } from '@/i18n'
import { forgetRecentOrders, readRecentOrders, rememberRecentOrders, type RecentOrderEntry } from '@/shared/recent-orders'
import { awaitingPayment, orderHistoryGroups, orderSearchMax, ordersHref, type OrdersQuery } from '@/shared/order-history'

export function OrdersClient({
  locale,
  store,
  initialOrders,
  initialGrant,
  cartCheckoutId,
  initialOrderId,
  query,
}: {
  locale: ResellerLocale
  store: ResellerPublicInfo | null
  initialOrders: ResellerBuyerOrdersResponse | null
  initialGrant: string | null
  cartCheckoutId: string | null
  initialOrderId: string | null
  query: OrdersQuery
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
  const [refreshing, setRefreshing] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [recentOrders, setRecentOrders] = useState<RecentOrderEntry[]>([])
  const [confirmForget, setConfirmForget] = useState(false)

  useEffect(() => {
    setOrdersData(initialOrders)
  }, [initialOrders])

  useEffect(() => {
    if (ordersData?.orders.length) {
      rememberRecentOrders(ordersData.orders)
    }
    setRecentOrders(readRecentOrders())
  }, [ordersData])

  const { tab, page, orderId, q } = query
  const [searching, startSearch] = useTransition()
  const search = (next: string) => startSearch(() => router.replace(ordersHref(tab, 1, undefined, next), { scroll: false }))
  const shownOrders = useRef(ordersData)
  shownOrders.current = ordersData
  const fetchOrders = useCallback(async (signal?: AbortSignal): Promise<boolean> => {
    const qs = new URLSearchParams({ locale, status: tab, page: String(page) })
    if (orderId) qs.set('orderId', orderId)
    if (q) qs.set('q', q)
    try {
      const res = await fetch(`/api/orders?${qs}`, { method: 'GET', cache: 'no-store', signal })
      if (res.status === 401) {
        router.refresh()
        return false
      }
      const payload = await res.json().catch(() => null) as (ResellerBuyerOrdersResponse & { code?: string }) | null
      if (signal?.aborted) return false
      if (!res.ok || !payload || !Array.isArray(payload.orders)) {
        setLoadError(localizedNorenError(locale, payload?.code, t.loadError))
        return false
      }
      setLoadError(null)
      const changed = JSON.stringify(payload) !== JSON.stringify(shownOrders.current)
      if (changed) setOrdersData(payload)
      return changed
    } catch {
      if (!signal?.aborted) setLoadError(localizedNorenError(locale, 'upstream_unreachable', t.loadError))
      return false
    }
  }, [router, locale, tab, page, orderId, q, t.loadError])

  const hasOpenOrders = useMemo(
    () => Boolean(
      ordersData?.counts?.awaiting || ordersData?.counts?.actionRequired || ordersData?.counts?.open ||
      ordersData?.pendingCheckouts?.length || ordersData?.checkoutHistory?.some(awaitingPayment) ||
      ordersData?.orders.some(o => o.status === 'PENDING' || o.status === 'WAITING' || o.refundState === 'REQUESTED'),
    ),
    [ordersData],
  )

  const signedIn = ordersData !== null
  const autoRefresh = useAutoRefresh({
    storageKey: 'misebako.autoRefresh.orders',
    active: signedIn,
    schedule: hasOpenOrders ? orderAutoRefreshSchedule : 30_000,
    paused: () => refreshing || searching || editingField(),
    poll: fetchOrders,
  })

  async function handleRefresh() {
    if (refreshing) return
    setRefreshing(true)
    try {
      await fetchOrders()
    } finally {
      setRefreshing(false)
    }
  }

  const groups = useMemo(() => ordersData ? orderHistoryGroups(ordersData) : [], [ordersData])
  const counts = ordersData?.counts
  // Action Required sits before Processing: those items wait on the buyer, not the supplier. A host too old to
  // count them does not know the tab either, so it is left out.
  const tabs: { key: OrdersQuery['tab']; label: string; count?: number; tone?: 'warning' }[] = [
    { key: 'ALL', label: t.allStatuses },
    { key: 'AWAITING', label: t.toPayTab, count: counts?.awaiting },
    ...(counts?.actionRequired !== undefined || tab === 'ACTION_REQUIRED'
      ? [{ key: 'ACTION_REQUIRED' as const, label: t.actionRequired.tab, count: counts?.actionRequired, tone: 'warning' as const }]
      : []),
    { key: 'OPEN', label: t.openStatuses, count: counts?.open },
    { key: 'DELIVERED', label: t.statusLabel.DELIVERED },
    { key: 'RELEASED', label: t.statusLabel.RELEASED },
    { key: 'REFUNDED', label: t.statusLabel.REFUNDED },
  ]

  return (
    <Stack gap="lg">
      <Group justify="space-between" align="flex-start" wrap="nowrap" gap="sm">
        <Title order={1}>{t.title}</Title>
        {ordersData && (
          <Group gap="sm" wrap="nowrap">
            <AutoRefreshToggle enabled={autoRefresh.enabled} onChange={autoRefresh.setEnabled} label={t.autoRefresh} />
            <ActionIcon variant="default" size="input-sm" loading={refreshing || autoRefresh.checking} onClick={handleRefresh}
              aria-label={norenMessages[locale].account.refresh} title={norenMessages[locale].account.refresh}>
              <RefreshCw size={16} />
            </ActionIcon>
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
          {loadError && (
            <Alert color="red" variant="light" role="alert">
              <Group justify="space-between" align="center" gap="sm" wrap="wrap">
                <Text size="sm">{loadError}</Text>
                <Button size="xs" variant="default" onClick={handleRefresh} loading={refreshing}>
                  {t.retryLoad}
                </Button>
              </Group>
            </Alert>
          )}

          <OrderSearch action="/orders" value={q ?? ''} hidden={{ status: tab === 'ALL' ? undefined : tab }}
            label={t.searchLabel} placeholder={t.searchPlaceholder} clearLabel={t.clearSearch} searchingLabel={t.searching}
            maxLength={orderSearchMax} pending={searching} onSearch={search} />
          <OrderTabs label={t.filterLabel} locale={locale} items={tabs.map(item => ({
            key: item.key, label: item.label, href: ordersHref(item.key, 1, undefined, q), active: item.key === tab,
            count: item.count, attention: Boolean(item.count), tone: item.tone, onSelect: () => router.push(ordersHref(item.key, 1, undefined, q)),
          }))} />
          {q && groups.length > 0 && <OrderSearchSummary clearLabel={t.clearSearch} clearHref={ordersHref(tab)}
            onClear={() => router.push(ordersHref(tab))}>{t.searchMatches(ordersData.matches ?? groups.length, q)}</OrderSearchSummary>}
          {groups.length
            ? <OrderHistoryTable groups={groups} locale={locale} linkedOrder={ordersData.linkedOrder} />
            : q
              ? <EmptyStatePanel icon={<BookOpen aria-hidden="true" />} title={t.searchNoMatchTitle} description={t.searchNoMatch(q, tab === 'ALL')}
                  actions={<Group gap="sm" justify="center">
                    {tab !== 'ALL' && <Button component={Link} href={ordersHref('ALL', 1, undefined, q)} variant="default">{t.searchAll}</Button>}
                    <Button component={Link} href={ordersHref(tab)} variant="default">{t.clearSearch}</Button>
                  </Group>} />
              : <EmptyStatePanel icon={<BookOpen aria-hidden="true" />} title={tab === 'ALL' ? t.emptyOrders : t.noOrdersMatch}
                description={tab === 'ALL' ? t.emptyOrdersHint : undefined}
                actions={tab === 'ALL'
                  ? <Button component={Link} href="/products" variant="default">{t.browse}</Button>
                  : <Button component={Link} href={ordersHref('ALL')} variant="default">{t.clearFilter}</Button>} />}
          <OrderPager label={t.pagination} page={ordersData.page ?? 1} totalPages={ordersData.totalPages ?? 1} pageLabel={t.page}
            previous={t.previous} next={t.next} href={target => ordersHref(tab, target, undefined, q)}
            onSelect={target => router.push(ordersHref(tab, target, undefined, q))} />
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
