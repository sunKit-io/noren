'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import {
  Alert,
  Anchor,
  Badge,
  Button,
  Code,
  Collapse,
  CopyButton,
  DataList,
  Group,
  Loader,
  Paper,
  Stack,
  Text,
  Title,
} from '@mantine/core'
import { formatPrice } from '@misebako/sdk/money'
import { credentialDefaultMaxChars } from '@misebako/sdk/quote-form'
import type {
  ResellerLocale,
  ResellerOrderDetailResponse,
  ResellerOrderMutationResponse,
  ResellerPublicInfo,
  ResellerRefundOptionsResponse,
} from '@misebako/sdk/schemas'
import { DeliveryCodeList } from '@misebako/ui/delivery-codes'
import { ItemRefundPicker, maskRefundItemHint } from '@misebako/ui/item-refund'
import { useOptionalMisebakoMessages } from '@misebako/ui/messages'
import { LocalTime } from '@misebako/ui/local-time'
import { AutoRefreshToggle, editingField, useAutoRefresh } from '@misebako/ui/auto-refresh'
import { isAwaitingInput, NeedsInputForm, OrderActionConfirm, orderItemDisplayState, orderRequiredAction } from '@misebako/ui/order-status'
import { OrderActionPanel, useBuyerActionClock } from '@misebako/ui/order-action'
import { orderStateTone, StatusBadge } from '@misebako/ui/status-badge'
import { ArrowLeft, Check, ChevronDown, Copy, KeyRound, ShoppingCart } from 'lucide-react'
import { OtpSigninCard } from '@/components/orders/otp-signin-card'
import { OriginalRefund } from '@/components/orders/original-refund'
import { useGrantExchange } from '@/components/orders/use-grant-exchange'
import { useLocalizedNorenError, useNorenMessages } from '@/i18n/context'
import { rememberRecentOrders } from '@/shared/recent-orders'

export function OrderDetailClient({
  locale,
  store,
  orderId,
  detail,
  initialGrant,
}: {
  locale: ResellerLocale
  store: Pick<ResellerPublicInfo, 'id' | 'botCheck'> | null
  orderId: string
  detail: ResellerOrderDetailResponse | null
  initialGrant: string | null
}) {
  const router = useRouter()
  const msgs = useNorenMessages()
  const formatError = useLocalizedNorenError()
  const t = msgs.orders
  const prodT = msgs.product

  const { exchanging, exchangeError } = useGrantExchange({
    initialGrant,
    errorFallback: t.exchangeFailed,
    replacePath: `/orders/${encodeURIComponent(orderId)}`,
  })

  const [detailState, setDetailState] = useState<ResellerOrderDetailResponse | null>(detail)
  const [credentialValue, setCredentialValue] = useState('')
  const [credentialBusy, setCredentialBusy] = useState(false)
  const [credentialSuccess, setCredentialSuccess] = useState<string | null>(null)
  const [confirmAction, setConfirmAction] = useState<'cancel' | 'refund' | null>(null)
  const [actionBusy, setActionBusy] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const [revealed, setRevealed] = useState(false)
  const [updateOpen, setUpdateOpen] = useState(false)
  // Refund options load when the buyer opens the refund panel; `refundOptionsFailed` still lets them refund every item left.
  const [refundOptions, setRefundOptions] = useState<ResellerRefundOptionsResponse | undefined>()
  const [refundOptionsFailed, setRefundOptionsFailed] = useState(false)
  const [refundNotice, setRefundNotice] = useState<string | null>(null)
  const itemRefundCopy = useOptionalMisebakoMessages()?.itemRefund

  useEffect(() => {
    setDetailState(detail)
  }, [detail])

  useEffect(() => {
    setRevealed(false)
  }, [orderId])

  const shownDetail = useRef(detailState)
  shownDetail.current = detailState
  // Resolves true when the order changed, so auto refresh starts checking quickly again.
  const refreshOrder = useCallback(async (signal?: AbortSignal): Promise<boolean> => {
    const res = await fetch(`/api/orders/${encodeURIComponent(orderId)}?locale=${locale}`, {
      method: 'GET',
      cache: 'no-store',
      signal,
    })
    if (res.status === 401) {
      router.refresh()
      return false
    }
    if (!res.ok) return false
    const next = await res.json().catch(() => null) as ResellerOrderDetailResponse | null
    if (!next || signal?.aborted) return false
    const changed = JSON.stringify(next) !== JSON.stringify(shownDetail.current)
    if (changed) setDetailState(next)
    return changed
  }, [orderId, locale, router])

  const order = detailState?.order
  // Re-renders when the verification link expires, so the page never offers a link that no longer works.
  const now = useBuyerActionClock(order ? [order] : [])
  const displayState = order ? orderItemDisplayState(order, now) : null
  // What this buyer must do before the order can go on: send required details or follow the supplier's link.
  const required = order ? orderRequiredAction(order, now) : undefined
  // A required input always wins; an optional replacement only applies while the order keeps processing.
  // Label and hint come from the supplier plugin, so nothing here knows which supplier or credential it is.
  const optional = order && !isAwaitingInput(order) ? order.inputUpdate : undefined
  const renew = order && isAwaitingInput(order) ? order.needsInput : optional ?? null
  // With no supplier complaint the replacement is a convenience, so it stays folded behind a quiet toggle.
  const collapsible = Boolean(renew && optional && !optional.reason)
  const openOrder = order?.status === 'PENDING' || order?.status === 'WAITING'
  useEffect(() => {
    if (order) {
      rememberRecentOrders([order])
    }
  }, [order])
  const shouldPoll = Boolean(
    order && (order.status === 'PENDING' || order.status === 'WAITING' || order.refundState === 'REQUESTED'),
  )

  const autoRefresh = useAutoRefresh({
    storageKey: 'misebako.autoRefresh.orders',
    active: shouldPoll,
    // Typing a credential or confirming an action holds checks, so a refresh never resets what is being entered.
    paused: () => credentialBusy || actionBusy || editingField(),
    poll: refreshOrder,
  })

  async function handleSubmitCredential(event: FormEvent) {
    event.preventDefault()
    if (!order || !renew || !credentialValue.trim() || credentialValue.length > credentialDefaultMaxChars || credentialBusy) return
    setCredentialBusy(true)
    setActionError(null)
    setCredentialSuccess(null)
    try {
      const res = await fetch(`/api/orders/${encodeURIComponent(order.id)}/credentials?locale=${locale}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fieldKey: renew.fieldKey,
          value: credentialValue,
        }),
      })
      const payload = await res.json().catch(() => ({})) as Partial<ResellerOrderMutationResponse> & { code?: string }
      if (!res.ok || !payload.order) {
        setActionError(formatError(payload.code, t.actionError))
        return
      }
      setCredentialValue('')
      setUpdateOpen(false)
      setCredentialSuccess(t.needsInputSuccess)
      setDetailState(prev => (prev ? { ...prev, order: payload.order! } : prev))
    } catch {
      setActionError(formatError('upstream_unreachable', t.actionError))
    } finally {
      setCredentialBusy(false)
    }
  }

  async function openRefund() {
    if (!order) return
    setConfirmAction('refund')
    setActionError(null)
    setRefundNotice(null)
    setRefundOptions(undefined)
    setRefundOptionsFailed(false)
    try {
      const res = await fetch(`/api/orders/${encodeURIComponent(order.id)}/refund-options?locale=${locale}`, { cache: 'no-store' })
      if (!res.ok) throw new Error(String(res.status))
      setRefundOptions(await res.json() as ResellerRefundOptionsResponse)
    } catch {
      setRefundOptionsFailed(true)
    }
  }

  async function handleConfirmOrderAction(items?: number[]) {
    if (!order || !confirmAction || actionBusy) return
    setActionBusy(true)
    setActionError(null)
    const endpoint = confirmAction === 'cancel' ? 'cancel' : 'refund'
    try {
      const res = await fetch(`/api/orders/${encodeURIComponent(order.id)}/${endpoint}?locale=${locale}`, {
        method: 'POST',
        ...(items && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ items }) }),
      })
      const payload = await res.json().catch(() => ({})) as Partial<ResellerOrderMutationResponse> & { code?: string }
      if (!res.ok || !payload.order) {
        setActionError(formatError(payload.code, t.actionError))
        // The window closed while the page was open: reload so the refund action gives way to the closed notice.
        if (payload.code === 'refund_window_expired') {
          setConfirmAction(null)
          await refreshOrder()
        }
        return
      }
      setConfirmAction(null)
      if (items && itemRefundCopy) setRefundNotice(itemRefundCopy.requested(items.length))
      setDetailState(prev => (prev ? { ...prev, order: payload.order! } : prev))
      await refreshOrder()
    } catch {
      setActionError(formatError('upstream_unreachable', t.actionError))
    } finally {
      setActionBusy(false)
    }
  }

  const canCancel = Boolean(order && openOrder && !order.cancelRequested && order.refundState === 'NONE')
  // The server only sends refundUntil while the window is open by its own clock, so the buyer's clock never decides.
  const canRefund = Boolean(order?.refundUntil && order.refundState === 'NONE')
  const refundClosed = Boolean(order?.refundClosedAt && order.refundState === 'NONE')

  const partialRefundedBig = BigInt(order?.partialRefundedMinor ?? '0')
  const detailRows: Array<{ label: string; value: ReactNode }> = order
    ? [
        { label: t.fulfillmentModeLabel, value: prodT.fulfillmentMode[order.fulfillmentMode] },
        ...(order.cartLabel ? [{ label: t.cartLabelTag, value: order.cartLabel }] : []),
        ...(order.accountMask ? [{ label: t.accountMaskTag, value: order.accountMask }] : []),
        {
          label: t.quantityLabel,
          value: <Text span fw={500}>{order.quantity}</Text>,
        },
        ...(order.promoCode ? [{ label: t.promoCodeLabel, value: order.promoCode }] : []),
        ...(order.originalTotalMinor
          ? [{
              label: t.originalTotalLabel,
              value: (
                <Text span>
                  {formatPrice(BigInt(order.originalTotalMinor), order.currency, locale)}
                </Text>
              ),
            }]
          : []),
        ...(order.discountMinor
          ? [{
              label: t.discountLabel,
              value: (
                <Text span c="teal">
                  −{formatPrice(BigInt(order.discountMinor), order.currency, locale)}
                </Text>
              ),
            }]
          : []),
        {
          label: t.totalPaidLabel,
          value: (
            <Text span fw={700}>
              {formatPrice(BigInt(order.totalMinor), order.currency, locale)}
            </Text>
          ),
        },
        ...(partialRefundedBig > 0n
          ? [{
              label: t.partialRefundedLabel,
              value: (
                <Text span c="dimmed" fw={500}>
                  {formatPrice(partialRefundedBig, order.currency, locale)}
                </Text>
              ),
            }]
          : []),
        ...(order.refundedItems?.length && itemRefundCopy
          ? [{
              label: t.refundedItemsLabel,
              value: <Text span fw={500}>{itemRefundCopy.progress(order.refundedItems.length, order.quantity)}</Text>,
            }]
          : []),
        // The stock policy and its deadline only apply once the order actually waits for stock;
        // showing them earlier reads as "this item is out of stock".
        ...(displayState === 'WAITING' ? [{ label: t.policyLabel, value: t.policyValue[order.policy] }] : []),
        {
          label: t.createdAtLabel,
          value: <LocalTime iso={order.createdAt} locale={locale} />,
        },
        ...(displayState === 'WAITING' && order.deadline
          ? [{
              label: t.deadlineLabel,
              value: <LocalTime iso={order.deadline} locale={locale} />,
            }]
          : []),
        ...(canRefund && order.refundUntil
          ? [{
              label: t.refundUntilLabel,
              value: <LocalTime iso={order.refundUntil} locale={locale} />,
            }]
          : []),
      ]
    : []

  return (
    <Stack gap="lg" maw="54rem">
      {/* Back opens the My Orders page that holds this order, with the whole order expanded. */}
      <Anchor component={Link} href={order?.orderId ? `/orders?orderId=${encodeURIComponent(order.orderId)}` : '/orders'} size="sm" w="fit-content">
        <Group gap={6}>
          <ArrowLeft size={15} aria-hidden="true" />
          {t.title}
        </Group>
      </Anchor>

      {exchanging ? (
        <Stack gap="md">
          <Title order={1}>{t.title}</Title>
          <Paper withBorder radius="md" p="xl">
            <Group justify="center" gap="sm" role="status">
              <Loader size="sm" />
              <Text size="sm">{t.exchangingGrant}</Text>
            </Group>
          </Paper>
        </Stack>
      ) : order && detailState && displayState ? (
        <Stack gap="md">
          {/* Like misebako, only waits with something to explain get a notice; the status itself updates quietly. */}
          {/* A step waiting on the buyer leads the page. The supplier's link is this buyer's credential, so the
              shared button opens it with no referrer or opener. */}
          {required?.type === 'external' && <OrderActionPanel action={required} messages={t.actionRequired} locale={locale} now={now} />}
          {shouldPoll && !required && (order.refundState === 'REQUESTED' && order.fulfillmentMode === 'REDEEM_CODE'
            || openOrder && order.external) && (
            <Alert variant="light" role="status" icon={<Loader size={15} />}>
              {order.refundState === 'REQUESTED' && order.fulfillmentMode === 'REDEEM_CODE' ? msgs.errors.refund_code_pending
                : msgs.errors.supplier_processing}
            </Alert>
          )}

          {credentialSuccess && (
            <Alert color="teal" variant="light" role="status">
              {credentialSuccess}
            </Alert>
          )}

          {refundNotice && order.refundState === 'REQUESTED' && (
            <Alert color="teal" variant="light" role="status">
              {refundNotice}
            </Alert>
          )}

          {/* While the refund panel is open it shows the error beside its own buttons. */}
          {actionError && confirmAction !== 'refund' && (
            <Alert color="red" variant="light" role="alert">
              {actionError}
            </Alert>
          )}

          {collapsible && (
            <Button variant="subtle" color="gray" size="compact-sm" style={{ alignSelf: 'flex-start' }}
              leftSection={<KeyRound size={14} />} rightSection={<ChevronDown size={14} style={{ transform: updateOpen ? 'rotate(180deg)' : undefined }} />}
              aria-expanded={updateOpen} aria-controls="input-update" disabled={credentialBusy}
              onClick={() => setUpdateOpen(value => !value)}>
              {t.needsInputUpdate(optional?.label)}
              <Badge component="span" size="xs" variant="light" color="gray" ml={6}>{t.actionRequired.optional}</Badge>
            </Button>
          )}
          {renew && (
            <Collapse expanded={!collapsible || updateOpen} id="input-update">
              {optional && !collapsible && <Badge size="xs" variant="light" color="gray" mb={6}>{t.actionRequired.optional}</Badge>}
              <NeedsInputForm
                needsInput={{ fieldKey: renew.fieldKey, reason: null, hint: renew.hint || (optional ? t.needsInputUpdateHint : '') }}
                value={credentialValue}
                onChange={setCredentialValue}
                onSubmit={handleSubmitCredential}
                busy={credentialBusy}
                labels={{
                  // The toggle already names the optional update; a second heading would repeat it.
                  title: collapsible ? '' : optional ? t.needsInputUpdateOptional(renew.label) : t.actionRequired.tab,
                  label: renew.label ?? t.needsInputLabel,
                  note: t.needsInputNote,
                  submit: t.needsInputSubmit,
                  toggleSecret: prodT.toggleSecret,
                }}
              />
            </Collapse>
          )}

          <Paper withBorder radius="md" p={{ base: 'md', sm: 'lg' }}>
            <Stack gap="sm">
              <Group justify="space-between" wrap="wrap" gap="sm">
                <Title order={1} size="h2">{order.title}</Title>
                <Group gap="sm" wrap="wrap">
                  {shouldPoll && (
                    <AutoRefreshToggle enabled={autoRefresh.enabled} onChange={autoRefresh.setEnabled} checking={autoRefresh.checking} label={t.autoRefresh} />
                  )}
                  <StatusBadge size="lg" tone={orderStateTone(displayState)}>
                    {t.statusLabel[displayState]}
                  </StatusBadge>
                </Group>
              </Group>

              <Group gap="xs" wrap="wrap" align="center">
                <Text size="xs" c="dimmed">
                  {t.itemId}:
                </Text>
                <Code>{order.id}</Code>
                <CopyButton value={order.id}>
                  {({ copied, copy }) => (
                    <Button
                      size="compact-xs"
                      variant={copied ? 'filled' : 'default'}
                      color={copied ? 'teal' : undefined}
                      leftSection={copied ? <Check size={12} aria-hidden /> : <Copy size={12} aria-hidden />}
                      onClick={copy}
                    >
                      {copied ? t.orderIdCopied : t.copyOrderId}
                    </Button>
                  )}
                </CopyButton>
                {!openOrder && order.refundState !== 'REQUESTED' && order.reason !== 'SUPPLIER_PRICE_CHANGED' && <Button
                  component={Link}
                  href={`/products/${encodeURIComponent(order.skuId)}`}
                  size="compact-xs"
                  variant="light"
                  leftSection={<ShoppingCart size={12} aria-hidden />}
                >
                  {t.reorder}
                </Button>}
              </Group>

              <DataList withDivider>
                {detailRows.map(({ label, value }) => (
                  <DataList.Item key={label}>
                    <DataList.ItemLabel>{label}</DataList.ItemLabel>
                    <DataList.ItemValue>{value}</DataList.ItemValue>
                  </DataList.Item>
                ))}
              </DataList>

              {refundClosed && !actionError && (
                <Alert color="gray" variant="light" mt="xs">
                  {msgs.errors.refund_window_expired}
                </Alert>
              )}
              {order.refundState === 'DECLINED' && (
                <Alert color="gray" variant="light" mt="xs">
                  {order.reason === 'REFUND_CODE_CONSUMED' ? msgs.errors.refund_code_consumed : t.refundDeclinedNotice}
                </Alert>
              )}
              <OriginalRefund key={order.id} id={order.id} locale={locale} status={`${order.status}:${order.partialRefundedMinor}`} refresh={async () => { await refreshOrder() }} />

              {order.reason && order.reason !== 'REFUND_CODE_CONSUMED' && (
                order.reason === 'SUPPLIER_PRICE_CHANGED' ? (
                  <Alert color="gray" variant="light" mt="xs">
                    <Stack gap="xs">
                      <Text size="sm">{t.priceChangedNotice}</Text>
                      <Anchor component={Link} href={`/products/${encodeURIComponent(order.skuId)}`} size="sm">
                        {t.reQuoteProduct}
                      </Anchor>
                    </Stack>
                  </Alert>
                ) : (
                  <Alert color="gray" variant="light" mt="xs">
                    {t.reasonLabels[order.reason] ?? formatError(order.reason.toLowerCase(), t.unknownReason)}
                  </Alert>
                )
              )}

              {(canCancel || canRefund) && (
                <Stack gap="xs" pt="xs">
                  {confirmAction === 'refund' ? (
                    <ItemRefundPicker
                      options={refundOptions}
                      failed={refundOptionsFailed}
                      locale={locale}
                      itemHints={revealed && detailState.deliveries ? detailState.deliveries.map(maskRefundItemHint) : undefined}
                      busy={actionBusy}
                      error={actionError}
                      onRefund={items => handleConfirmOrderAction(items)}
                      onBack={() => { setConfirmAction(null); setActionError(null) }}
                    />
                  ) : confirmAction ? (
                    <OrderActionConfirm
                      warning={t.cancelOrderWarning}
                      confirmLabel={t.cancelOrderConfirm}
                      keepLabel={msgs.region.back}
                      submittingLabel={t.submittingLabel}
                      busy={actionBusy}
                      onConfirm={() => handleConfirmOrderAction()}
                      onCancel={() => setConfirmAction(null)}
                    />
                  ) : (
                    <Group gap="xs" wrap="wrap" justify="flex-end">
                      {canCancel && (
                        <Button variant="light" color="red" size="xs" onClick={() => setConfirmAction('cancel')}>
                          {t.cancelOrder}
                        </Button>
                      )}
                      {canRefund && (
                        <Button variant="light" color="red" size="xs" onClick={() => void openRefund()}>
                          {t.requestRefund}
                        </Button>
                      )}
                    </Group>
                  )}
                </Stack>
              )}
            </Stack>
          </Paper>

          {/* Like misebako, the codes box appears only once something was delivered. */}
          {detailState.deliveries?.length ? <Paper withBorder radius="md" p={{ base: 'md', sm: 'lg' }}>
            <Stack gap="md">
              <Group justify="space-between" wrap="wrap" gap="sm">
                <Group gap="xs">
                  <KeyRound size={18} aria-hidden />
                  <Title order={2} size="h4">{t.deliveriesTitle}</Title>
                </Group>
                <Button size="xs" variant={revealed ? 'default' : 'filled'} aria-expanded={revealed}
                  onClick={() => setRevealed(value => !value)}>
                  {revealed ? t.hide : t.reveal}
                </Button>
              </Group>

              {revealed && (
                <DeliveryCodeList
                  items={detailState.deliveries}
                  copyLabel={t.copyCode}
                  copiedLabel={t.copied}
                  copyAllLabel={t.copyAllCodes}
                  copiedAllLabel={t.copiedAllCodes}
                  downloadLabel={t.downloadCodes}
                  downloadFileName={`item-${order.id.slice(0, 8)}-codes.txt`}
                  refundedItems={order.refundedItems}
                  refundedLabel={itemRefundCopy?.states.refunded}
                  pendingLabel={itemRefundCopy?.states.refund_pending}
                />
              )}
            </Stack>
          </Paper> : null}
        </Stack>
      ) : (
        <Stack gap="md">
          <Title order={1}>{t.title}</Title>
          {exchangeError && (
            <Alert color="orange" variant="light">
              {exchangeError}
            </Alert>
          )}
          <OtpSigninCard locale={locale} store={store} />
        </Stack>
      )}
    </Stack>
  )
}
