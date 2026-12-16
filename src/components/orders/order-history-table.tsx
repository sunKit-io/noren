'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Anchor, Button } from '@mantine/core'
import { formatPrice } from '@misebako/sdk/money'
import type { ResellerLocale, ResellerOrderSummary } from '@misebako/sdk/schemas'
import { LocalTime } from '@misebako/ui/local-time'
import { orderItemDisplayState, orderRequiredAction, orderSummaryState } from '@misebako/ui/order-status'
import { OrderActionButton, orderActionHint, useBuyerActionClock } from '@misebako/ui/order-action'
import { OrderCards, type OrderCardData, type OrderCardItem } from '@misebako/ui/order-cards'
import { CheckoutLink } from '@misebako/ui/pending-checkout-table'
import { checkoutStateTone, orderStateTone } from '@misebako/ui/status-badge'
import { OfferPriceText } from '@/components/checkout/checkout-amounts'
import { norenMessages } from '@/i18n'
import { awaitingPayment, orderRef, type OrderHistoryGroup } from '@/shared/order-history'

/**
 * My Orders, one card per order: its first product, total, date and time, number, where it stands and
 * what to do next. An order with several items lists them behind a toggle; an item repeats the status
 * only when it differs from its order's.
 */
export function OrderHistoryTable({ groups, locale, linkedOrder }: { groups: OrderHistoryGroup[]; locale: ResellerLocale; linkedOrder?: string }) {
  const t = norenMessages[locale].orders
  const router = useRouter()
  // Re-renders when a shown verification link expires, so a card drops it at once.
  const now = useBuyerActionClock(groups.flatMap(group => group.items))
  const product = (title: string, skuId?: string | null) => skuId
    ? <Anchor component={Link} href={`/products/${encodeURIComponent(skuId)}`} c="inherit">{title}</Anchor>
    : title
  const reorder = (skuId?: string | null) => skuId &&
    <Button component={Link} href={`/products/${encodeURIComponent(skuId)}`} size="xs" variant="default">{t.reorder}</Button>
  // Details stays a secondary action; the step the buyer must take is the card's primary one.
  const view = (item: ResellerOrderSummary) =>
    <Button component={Link} href={`/orders/${item.id}`} size="xs" variant="default" aria-label={t.viewOrderFor(item.title)}>{t.viewOrder}</Button>
  const price = (item: ResellerOrderSummary) => <OfferPriceText minor={item.totalMinor} currency={item.currency}
    size="sm" fw={400} showBaseWhenConverted />

  function card(group: OrderHistoryGroup): OrderCardData {
    const { checkout } = group
    const lines = checkout?.items ?? group.items
    const quantity = lines.reduce((sum, item) => sum + item.quantity, 0)
    const base = {
      key: group.key,
      amount: formatPrice(BigInt(group.totalMinor), group.currency, locale),
      more: lines.length > 1 ? t.moreItems(lines.length - 1) : undefined,
      // The order the link from an order's page named opens with its items showing.
      defaultExpanded: Boolean(linkedOrder) && group.orderId === linkedOrder,
    }
    const facts = [
      <LocalTime key="time" iso={group.createdAt} locale={locale} />,
      group.orderId ? `#${orderRef(group.orderId)}` : null,
      lines.length > 1 ? t.orderCount(quantity) : null,
    ]

    if (checkout) {
      const resumable = 'checkoutUrl' in checkout
      const awaiting = awaitingPayment(checkout)
      const settleFailed = !resumable && checkout.state === 'RESELLER_SETTLE_FAILED'
      const closed = !resumable && (checkout.state === 'EXPIRED' || checkout.state === 'CANCELLED')
      const label = resumable
        ? checkout.state === 'OPEN' ? t.checkoutOpen : t.awaitingPayment
        : checkout.refundStatus ? t.resellerRefundStatus[checkout.refundStatus] : t.checkoutRecordState[checkout.state]
      const first = checkout.items[0]
      return {
        ...base,
        title: first ? product(first.title, first.skuId) : label,
        meta: facts,
        status: {
          tone: awaiting ? 'progress' : checkoutStateTone(checkout.state),
          label,
          hint: resumable ? t.resumeCheckoutHint : settleFailed ? t.resellerSettleFailedNote : undefined,
        },
        actions: resumable
          ? <CheckoutLink href={checkout.checkoutUrl} description={base.amount}>{t.resumeCheckout}</CheckoutLink>
          : closed && reorder(first?.skuId),
        attention: awaiting,
        muted: closed,
      }
    }

    const first = group.items[0]!
    const states = group.items.map(item => orderItemDisplayState(item, now))
    const summary = orderSummaryState(states)
    const state = summary.state ?? states[0]!
    const lead = group.items[states.indexOf(state)] ?? first
    // An order waiting on the buyer says so first, even while some of its items are already delivered.
    const required = state === 'ACTION_REQUIRED' ? orderRequiredAction(lead, now) : undefined
    const label = summary.partial ? t.deliveredOf(summary.delivered, summary.total) : t.statusLabel[state]
    const single = group.items.length === 1
    // Required details are sent on the item's page; a verification link opens the supplier's page directly.
    const act = required && <OrderActionButton action={required} messages={t.actionRequired} size="xs"
      onUpdate={() => router.push(`/orders/${lead.id}`)} />
    // While any item waits on the buyer every row shows its own status, so the one to act on stands out.
    const items: OrderCardItem[] | undefined = single ? undefined : group.items.map(item => {
      const itemState = orderItemDisplayState(item, now)
      return {
        key: item.id,
        title: product(item.title, item.skuId),
        meta: [item.quantity > 1 ? t.quantityText(item.quantity) : null, item.cartLabel, item.accountMask],
        amount: price(item),
        status: t.statusLabel[itemState] === label && !required ? null : { tone: orderStateTone(itemState), label: t.statusLabel[itemState] },
        action: view(item),
      }
    })
    return {
      ...base,
      title: product(first.title, first.skuId),
      amount: single ? price(first) : base.amount,
      meta: single ? [...facts, first.cartLabel, first.accountMask] : facts,
      status: { tone: summary.partial ? 'progress' : orderStateTone(state), label, hint: required && orderActionHint(required, t.actionRequired) },
      // One item: its actions live on the card, led by the step it waits on. Several: each item has its own Details,
      // and the card raises the step of the first item waiting on the buyer once, rather than in every row.
      actions: single
        ? <>{act}{view(first)}{first.status === 'RELEASED' && reorder(first.skuId)}</>
        : act,
      attention: Boolean(required),
      items,
    }
  }

  return <OrderCards label={t.title} orders={groups.map(card)} toggle={{ show: t.showItems, hide: t.hideItems }} />
}
