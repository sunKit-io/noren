'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react'
import { Alert, Badge, Button, Divider, Group, NumberInput, Stack, Text, TextInput } from '@mantine/core'
import { compactQuoteFieldAnswers, stripCredentialAnswers, validateQuoteFieldAnswers, visibleQuoteFields } from '@misebako/sdk/quote-form'
import type {
  ResellerCatalogItem,
  ResellerCheckoutLineInput,
  ResellerLocale,
  ResellerPriceRequestStatusResponse,
} from '@misebako/sdk/schemas'
import { startAutoRefresh, type AutoRefreshController } from '@misebako/ui/auto-refresh'
import { PromoCodeInput } from '@misebako/ui/cart'
import {
  CheckoutActions,
  CheckoutPageLayout,
  CheckoutProgress,
  CheckoutSummaryItem,
  PriceHold,
} from '@misebako/ui/checkout-page'
import { DeliveryNote } from '@misebako/ui/delivery-note'
import { useMisebakoMessages } from '@misebako/ui/messages'
import { useExpiryClock } from '@misebako/ui/offer-price'
import { ProductCover } from '@misebako/ui/product-gallery'
import { QuoteFormFields } from '@misebako/ui/quote-fields'
import { ArrowRight } from 'lucide-react'
import { useCart } from '@/components/checkout/cart-provider'
import { NorenCheckoutAmounts, OfferPriceText } from '@/components/checkout/checkout-amounts'
import { usePromoPreview } from '@/components/checkout/use-promo-preview'
import { useDisplayPrices } from '@/components/layout/display-currency'
import { useBuyer } from '@/components/orders/buyer-provider'
import { useLocalizedNorenError, useNorenMessages } from '@/i18n/context'
import {
  deliveryKind,
  isAvailableForOrder,
  isConfigurableItem,
  isOfferStale,
  itemDisplayName,
  itemImages,
  itemVariantTitle,
  productUrl,
  quantityLimit,
} from '@/shared/catalog'
import { fieldForDecline, quoteStateForStatus, type QuoteState } from '@/shared/quote-state'
import { clearSavedPromo, readSavedPromo } from '@/shared/promo-storage'

/**
 * Product checkout page, laid out like Misebako's: the details form beside an
 * order summary. Fixed-price items pick a quantity; items priced from the
 * buyer's answers get a quote first. Payment continues on the hosted checkout.
 */
export function ProductCheckout({
  item,
  affiliateEnabled,
  locale,
  initialQuantity,
  initialReferralCode = null,
  replacePriceRequestId = null,
}: {
  item: ResellerCatalogItem
  affiliateEnabled: boolean
  locale: ResellerLocale
  initialQuantity: number
  initialReferralCode?: string | null
  replacePriceRequestId?: string | null
}) {
  const router = useRouter()
  const { addConfigured } = useCart()
  const { baseCurrency, currency } = useDisplayPrices()
  const { session: buyerSession } = useBuyer()
  // The hosted payment page asks guests for their email; a signed-in buyer's is passed along.
  const email = buyerSession?.email ?? ''
  const msgs = useNorenMessages()
  const formatError = useLocalizedNorenError()
  const flow = useMisebakoMessages().checkoutFlow
  const prodT = msgs.product
  const cartT = msgs.cart
  const errT = msgs.errors
  const navT = msgs.nav

  const [quoteState, setQuoteState] = useState<QuoteState>({ phase: 'form' })
  const { phase } = quoteState
  const quote = quoteState.phase === 'quoted' ? quoteState.quote : null
  const declineCode = 'code' in quoteState ? quoteState.code ?? null : null
  const deadlines = useMemo(() => [item.priceUntil, quote?.expiresAt], [item.priceUntil, quote?.expiresAt])
  const nowMs = useExpiryClock(undefined, deadlines)

  const configurable = isConfigurableItem(item)
  const stale = item.priceUnavailable || (nowMs !== null && isOfferStale(item, nowMs))
  const available = !stale && isAvailableForOrder(item)
  const maxQty = Math.max(1, quantityLimit(item))
  const title = itemDisplayName(item)
  const productHref = productUrl(item)

  const [qty, setQty] = useState<number | string>(() => Math.min(initialQuantity, maxQty))
  const [promoCodeInput, setPromoCodeInput] = useState('')
  const [referralCode, setReferralCode] = useState(initialReferralCode ?? '')
  const [busy, setBusy] = useState<'checkout' | 'cart' | null>(null)
  const [error, setError] = useState<string | null>(null)

  const fields = useMemo(() => item.quoteForm ?? [], [item.quoteForm])
  const hasCredentials = fields.some(field => field.type === 'credential')
  const [inputs, setInputs] = useState<Record<string, string>>({})
  const currentRequest = useRef<AbortController | null>(null)
  const errorGroup = useRef<HTMLDivElement>(null)
  const fieldErrorId = useId()
  // A decline that names one field returns the buyer to that field with the reason beside it.
  const errorField = fieldForDecline(declineCode, fields)
  const blockedQuote = !errorField && Boolean(declineCode?.startsWith('quote_blocked_'))

  useEffect(() => {
    const saved = readSavedPromo()
    if (saved) setPromoCodeInput(prev => prev || saved)
  }, [])

  useEffect(() => {
    if (phase === 'form' && errorField) errorGroup.current?.querySelector<HTMLElement>('textarea, input, select')?.focus()
  }, [phase, errorField])

  useEffect(() => () => currentRequest.current?.abort(), [])

  const quoteExpired = quote !== null && nowMs !== null && Date.parse(quote.expiresAt) <= nowMs
  useEffect(() => {
    if (phase === 'quoted' && quoteExpired) setQuoteState({ phase: 'expired' })
  }, [phase, quoteExpired])

  const qtyNum = typeof qty === 'number' ? qty : Number(qty)
  const validQty = Number.isInteger(qtyNum) && qtyNum >= 1 && qtyNum <= maxQty
  const qtyOverMax = Number.isFinite(qtyNum) && qtyNum > maxQty
  const unitMinor = item.retailUnitMinor !== null ? BigInt(item.retailUnitMinor) : null

  const lines = useMemo<ResellerCheckoutLineInput[]>(() => {
    if (configurable) return quote && phase === 'quoted' ? [{ skuId: item.skuId, quantity: 1, priceRequestId: quote.priceRequestId }] : []
    return validQty ? [{ skuId: item.skuId, quantity: qtyNum }] : []
  }, [configurable, quote, phase, item.skuId, validQty, qtyNum])

  const promoPreview = usePromoPreview({ items: lines, promoCode: promoCodeInput, email, enabled: available && lines.length > 0 })
  const promoHasError = Boolean(promoCodeInput.trim() && promoPreview.errorCode)
  const promoVerified = Boolean(promoCodeInput.trim() && promoPreview.value?.promoCode)
  const blockedByPromo = Boolean(promoCodeInput.trim() && (promoPreview.loading || promoPreview.errorCode))
  const discounts = promoPreview.value
    ? [{ kind: 'promo' as const, code: promoPreview.value.promoCode, savings: BigInt(promoPreview.value.discountMinor) }]
    : undefined
  const fixedTotal = promoPreview.value
    ? BigInt(promoPreview.value.totalMinor)
    : unitMinor !== null && validQty ? unitMinor * BigInt(qtyNum) : null
  const quoteTotal = quote ? BigInt(promoPreview.value?.totalMinor ?? quote.total) : null

  function backToForm() {
    currentRequest.current?.abort()
    setQuoteState({ phase: 'form' })
    setError(null)
  }

  async function requestQuote() {
    setError(null)
    if (!validateQuoteFieldAnswers(fields, inputs)) {
      setQuoteState({ phase: 'form' })
      setError(formatError('invalid_quote_inputs', prodT.quoteError))
      return
    }
    currentRequest.current?.abort()
    const request = new AbortController()
    currentRequest.current = request
    setQuoteState({ phase: 'polling' })

    function finish(state: QuoteState, error?: string) {
      if (request.signal.aborted) return
      request.abort()
      setQuoteState(state)
      if (error) setError(error)
    }

    try {
      const response = await fetch('/api/price-requests', {
        method: 'POST',
        signal: request.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ skuId: item.skuId, inputs: compactQuoteFieldAnswers(fields, inputs), locale }),
      })
      const created = await response.json().catch(() => ({})) as { id?: string; expiresAt?: string; code?: string }
      if (request.signal.aborted) return
      if (!response.ok || !created.id) return finish({ phase: 'form' }, formatError(created.code, prodT.quoteError))
      const url = `/api/price-requests/${encodeURIComponent(created.id)}`
      const deadline = Date.parse(created.expiresAt ?? '')
      if (!Number.isFinite(deadline)) return finish({ phase: 'form' }, prodT.quoteError)

      async function poll(signal: AbortSignal) {
        if (Date.now() >= deadline) return finish({ phase: 'expired' })
        const res = await fetch(url, { cache: 'no-store', signal })
        if (res.status === 429 || res.status >= 500) return false
        const status = await res.json().catch(() => null) as (ResellerPriceRequestStatusResponse & { code?: string }) | null
        if (!res.ok || !status) return finish({ phase: 'form' }, formatError(status?.code, prodT.quoteError))
        const state = quoteStateForStatus(status, fields)
        if (state.phase === 'polling') return true
        const message = state.phase === 'form' && state.code === 'invalid_quote_inputs' ? formatError(state.code, prodT.quoteError) : undefined
        finish(state, message)
      }

      let refresh: AutoRefreshController | undefined
      const timer = setTimeout(() => {
        refresh = startAutoRefresh({ poll, schedule: [{ ms: 1500, times: 1 }, { ms: 3000 }] })
        if (!document.hidden) void refresh.now()
      }, 600)
      request.signal.addEventListener('abort', () => {
        clearTimeout(timer)
        refresh?.stop()
      }, { once: true })
    } catch {
      finish({ phase: 'form' }, formatError('upstream_unreachable', prodT.quoteError))
    }
  }

  async function checkout() {
    if (busy || !lines.length || blockedByPromo) return
    setBusy('checkout')
    setError(null)
    try {
      const res = await fetch('/api/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': crypto.randomUUID() },
        body: JSON.stringify({
          items: lines,
          ...(promoPreview.value ? { promoCode: promoPreview.value.promoCode } : {}),
          ...(affiliateEnabled && referralCode.trim() ? { referralCode: referralCode.trim().toUpperCase() } : {}),
          ...(email.trim() ? { email: email.trim() } : {}),
          locale,
          currency,
        }),
      })
      const payload = await res.json().catch(() => ({})) as { checkoutUrl?: string; code?: string }
      if (!res.ok || !payload.checkoutUrl) {
        setError(formatError(payload.code, prodT.checkoutError))
        setBusy(null)
        return
      }
      clearSavedPromo()
      setInputs(current => stripCredentialAnswers(fields, current) ?? {})
      window.location.assign(payload.checkoutUrl)
    } catch {
      setError(prodT.checkoutError)
      setBusy(null)
    }
  }

  async function addToCart() {
    if (!quote || busy) return
    setBusy('cart')
    setError(null)
    const result = await addConfigured(quote.priceRequestId, replacePriceRequestId ?? undefined)
    if (!result.ok) {
      setError(formatError(result.code, cartT.addConfiguredError))
      setBusy(null)
      return
    }
    setInputs({})
    router.push('/cart')
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    if (configurable && phase === 'form') void requestQuote()
    else void checkout()
  }

  const buyerFields = (
    <>
      <PromoCodeInput
        label={cartT.promoCodeLabel}
        value={promoCodeInput}
        disabled={Boolean(busy)}
        error={promoHasError ? formatError(promoPreview.errorCode, formatError('promo_unavailable', prodT.checkoutError)) : undefined}
        checking={promoPreview.loading}
        checkingLabel={cartT.checkingPromo}
        verified={promoVerified}
        verifiedLabel={cartT.validPromo}
        onChange={value => {
          setPromoCodeInput(value)
          if (!value.trim()) clearSavedPromo()
          setError(null)
        }}
      />
      {affiliateEnabled && (
        <TextInput
          label={cartT.referralCodeLabel}
          placeholder={cartT.referralPlaceholder}
          description={initialReferralCode && referralCode.trim().toUpperCase() === initialReferralCode
            ? cartT.referralAppliedNote(initialReferralCode)
            : undefined}
          value={referralCode}
          onChange={event => setReferralCode(event.currentTarget.value)}
          maxLength={64}
          disabled={Boolean(busy)}
        />
      )}
    </>
  )

  const checkoutButton = (
    <Button type="submit" size="md" loading={busy === 'checkout'} disabled={busy === 'cart' || blockedByPromo || !lines.length}
      rightSection={<ArrowRight size={16} aria-hidden />}>
      {busy === 'checkout' ? prodT.checkoutRedirecting : prodT.proceedToCheckout}
    </Button>
  )

  function body() {
    if (!available) {
      return (
        <Stack gap="md" align="flex-start">
          <Alert color="gray" variant="light" w="100%">{flow.unavailable}</Alert>
          <Button component={Link} href={productHref} variant="default">{errT.quote_back_to_product}</Button>
        </Stack>
      )
    }
    if (configurable && (phase === 'declined' || phase === 'expired')) {
      return (
        <Stack gap="md">
          <Alert color={phase === 'declined' ? 'red' : 'orange'} variant="light" role="alert">
            {phase === 'declined' ? formatError(declineCode, prodT.quoteDeclined) : prodT.quoteExpired}
          </Alert>
          <CheckoutActions>
            {blockedQuote
              ? <Button component={Link} href={productHref} size="md" variant="default">{errT.quote_back_to_product}</Button>
              : <Button size="md" onClick={backToForm}>{prodT.reQuote}</Button>}
          </CheckoutActions>
        </Stack>
      )
    }

    const quoted = configurable && phase === 'quoted' && quote !== null
    return (
      <form onSubmit={onSubmit}>
        <Stack gap="md">
          {visibleQuoteFields(fields, inputs).map(field => (
            <div key={field.key} ref={field.key === errorField ? errorGroup : undefined}
              role={field.key === errorField ? 'group' : undefined}
              aria-describedby={field.key === errorField ? fieldErrorId : undefined}>
              <QuoteFormFields
                fields={[field]}
                form={fields}
                values={inputs}
                locale={locale}
                disabled={phase !== 'form' || Boolean(busy)}
                onChange={(key, value) => {
                  setInputs(prev => ({ ...prev, [key]: value }))
                  if (key === errorField) setQuoteState({ phase: 'form' })
                }}
                labels={{
                  stepRange: prodT.stepRange,
                  invalidStep: prodT.invalidStep,
                  toggleSecret: prodT.toggleSecret,
                  selectPlaceholder: prodT.selectPlaceholder,
                }}
              />
              {field.key === errorField && (
                <Text id={fieldErrorId} size="sm" c="red" role="alert">
                  {formatError(declineCode, errT.invalid_quote_field)}
                </Text>
              )}
            </div>
          ))}
          {configurable && hasCredentials && phase === 'form' && (
            <Text size="xs" c="dimmed">{prodT.credentialPrivacyNote}</Text>
          )}

          {!configurable && (
            <NumberInput
              label={prodT.quantity}
              value={qty}
              onChange={setQty}
              min={1}
              max={maxQty}
              clampBehavior="none"
              allowDecimal={false}
              allowNegative={false}
              required
              disabled={Boolean(busy)}
              maw={200}
              error={qtyOverMax ? prodT.quantityOverMax(maxQty) : undefined}
            />
          )}

          {(!configurable || quoted) && buyerFields}

          {error && <Alert color="red" variant="light" role="alert">{error}</Alert>}
          {phase === 'polling' && <Text role="status" c="dimmed">{prodT.quotingStatus}</Text>}

          <CheckoutActions>
            {configurable && phase === 'polling' && (
              <Button type="button" size="md" variant="default" onClick={backToForm}>{prodT.cancelQuote}</Button>
            )}
            {configurable && phase === 'form' && (
              <Button type="submit" size="md" rightSection={<ArrowRight size={16} aria-hidden />}>{flow.getQuote}</Button>
            )}
            {quoted && (
              <>
                <Button type="button" size="md" variant="default" disabled={Boolean(busy)} onClick={backToForm}>{flow.edit}</Button>
                <Button type="button" size="md" variant="default" loading={busy === 'cart'} disabled={busy === 'checkout'} onClick={() => void addToCart()}>
                  {prodT.addConfiguredToCart}
                </Button>
              </>
            )}
            {(!configurable || quoted) && checkoutButton}
          </CheckoutActions>
        </Stack>
      </form>
    )
  }

  const delivery = deliveryKind(item)
  const summary = (
    <>
      <CheckoutSummaryItem
        image={<ProductCover image={itemImages(item)[0]} title={title} ratio={1} />}
        title={title}
        subtitle={quote?.title ?? itemVariantTitle(item)}
        meta={configurable ? undefined : `${prodT.quantity}: ${validQty ? qtyNum : Math.min(initialQuantity, maxQty)}`}
      />
      {delivery && <DeliveryNote kind={delivery}>{prodT.delivery[delivery]}</DeliveryNote>}
      <Divider />
      {quote && phase === 'quoted' ? (
        <Stack gap="sm">
          {item.allowBackorder && <Badge variant="light" color="gray" w="fit-content">{prodT.backorderBadge}</Badge>}
          {quote.cartLabel && <Text size="sm" fw={600} style={{ overflowWrap: 'anywhere' }}>{quote.cartLabel}</Text>}
          {quote.accountMask && (
            <Group justify="space-between" align="baseline" gap="xs" wrap="nowrap">
              <Text size="sm" c="dimmed" style={{ flexShrink: 0 }}>{prodT.targetAccount}</Text>
              <Text size="sm" fw={500} ta="end" miw={0} style={{ overflowWrap: 'anywhere' }}>{quote.accountMask}</Text>
            </Group>
          )}
          {quote.eligibilitySummary && (
            <Stack gap={2}>
              <Text size="xs" c="dimmed">{prodT.eligibility}</Text>
              <Text size="sm" style={{ overflowWrap: 'anywhere', whiteSpace: 'pre-line' }}>{quote.eligibilitySummary}</Text>
            </Stack>
          )}
          <NorenCheckoutAmounts total={quoteTotal} currency={quote.currency} reviewed discounts={discounts} />
          <PriceHold expiresAt={quote.expiresAt} />
        </Stack>
      ) : !configurable && fixedTotal !== null ? (
        <Stack gap="sm">
          {unitMinor !== null && (
            <Group justify="space-between" gap="xs">
              <Text size="sm" c="dimmed">{flow.unitPrice}</Text>
              <OfferPriceText minor={unitMinor} size="sm" fw={600} align="flex-end" />
            </Group>
          )}
          <NorenCheckoutAmounts total={fixedTotal} currency={baseCurrency} reviewed={false} calculator discounts={discounts} />
        </Stack>
      ) : (
        <Stack gap={4}>
          {unitMinor !== null && (
            <Group justify="space-between" gap="xs">
              <Text size="sm" c="dimmed">{flow.unitPrice}</Text>
              <OfferPriceText minor={unitMinor} size="sm" fw={600} align="flex-end" />
            </Group>
          )}
          {configurable && <Text size="xs" c="dimmed">{flow.priceAtQuote}</Text>}
        </Stack>
      )}
    </>
  )

  return (
    <CheckoutPageLayout
      LinkComponent={Link}
      breadcrumbs={[{ label: navT.products, href: '/products' }, { label: title, href: productHref }]}
      progress={<CheckoutProgress step="details" />}
      summary={summary}
    >
      {body()}
    </CheckoutPageLayout>
  )
}
