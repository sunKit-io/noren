'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react'
import { Alert, Badge, Button, Divider, Group, NumberInput, Stack, Text, TextInput } from '@mantine/core'
import { compactQuoteFieldAnswers, stripCredentialAnswers, validateQuoteFieldAnswers } from '@misebako/sdk/quote-form'
import type {
  ResellerCatalogItem,
  ResellerCheckoutLineInput,
  ResellerLocale,
  ResellerPriceRequestStatusResponse,
  ResellerQuotedSnapshot,
} from '@misebako/sdk/schemas'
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
import { clearSavedPromo, readSavedPromo } from '@/shared/promo-storage'

type QuotePhase = 'form' | 'polling' | 'quoted' | 'declined' | 'expired'

/** The field a declined quote asks the buyer to correct, when the form has it. */
function fieldForDecline(code: string | null, fields: readonly { key: string; type?: string }[]): string | undefined {
  const sessionError = code === 'quote_session_expired' || code === 'quote_session_invalid'
  return fields.find(field => sessionError ? field.key === 'session' && field.type === 'credential'
    : code === `quote_${field.key}_invalid`)?.key
}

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
  const msgs = useNorenMessages()
  const formatError = useLocalizedNorenError()
  const flow = useMisebakoMessages().checkoutFlow
  const prodT = msgs.product
  const cartT = msgs.cart
  const errT = msgs.errors
  const navT = msgs.nav

  const [quote, setQuote] = useState<ResellerQuotedSnapshot | null>(null)
  const deadlines = useMemo(() => [item.priceUntil, quote?.expiresAt], [item.priceUntil, quote?.expiresAt])
  const nowMs = useExpiryClock(undefined, deadlines)

  const configurable = isConfigurableItem(item)
  const stale = item.priceUnavailable || (nowMs !== null && isOfferStale(item, nowMs))
  const available = !stale && isAvailableForOrder(item)
  const maxQty = Math.max(1, quantityLimit(item))
  const title = itemDisplayName(item)
  const productHref = productUrl(item)

  const [qty, setQty] = useState<number | string>(() => Math.min(initialQuantity, maxQty))
  const [email, setEmail] = useState('')
  const [promoCodeInput, setPromoCodeInput] = useState('')
  const [referralCode, setReferralCode] = useState(initialReferralCode ?? '')
  const [busy, setBusy] = useState<'checkout' | 'cart' | null>(null)
  const [error, setError] = useState<string | null>(null)

  const fields = useMemo(() => item.quoteForm ?? [], [item.quoteForm])
  const hasCredentials = fields.some(field => field.type === 'credential')
  const [inputs, setInputs] = useState<Record<string, string>>({})
  const [phase, setPhase] = useState<QuotePhase>('form')
  const [declineCode, setDeclineCode] = useState<string | null>(null)
  const pollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pollGenRef = useRef(0)
  const errorGroup = useRef<HTMLDivElement>(null)
  const fieldErrorId = useId()
  // A decline that names one field returns the buyer to that field with the reason beside it.
  const errorField = fieldForDecline(declineCode, fields)
  const blockedQuote = !errorField && Boolean(declineCode?.startsWith('quote_blocked_'))

  const emailTouchedRef = useRef(false)
  useEffect(() => {
    if (buyerSession?.email && !emailTouchedRef.current && !email) setEmail(buyerSession.email)
  }, [buyerSession?.email])

  useEffect(() => {
    const saved = readSavedPromo()
    if (saved) setPromoCodeInput(prev => prev || saved)
  }, [])

  useEffect(() => {
    if (phase === 'form' && errorField) errorGroup.current?.querySelector<HTMLElement>('textarea, input, select')?.focus()
  }, [phase, errorField])

  useEffect(() => () => {
    pollGenRef.current += 1
    if (pollTimerRef.current) clearTimeout(pollTimerRef.current)
  }, [])

  const quoteExpired = quote !== null && nowMs !== null && Date.parse(quote.expiresAt) <= nowMs
  useEffect(() => {
    if (phase === 'quoted' && quoteExpired) setPhase('expired')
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
  const discount = promoPreview.value
    ? { code: promoPreview.value.promoCode, savings: BigInt(promoPreview.value.discountMinor) }
    : undefined
  const fixedTotal = promoPreview.value
    ? BigInt(promoPreview.value.totalMinor)
    : unitMinor !== null && validQty ? unitMinor * BigInt(qtyNum) : null
  const quoteTotal = quote ? BigInt(promoPreview.value?.totalMinor ?? quote.total) : null

  function stopPolling() {
    pollGenRef.current += 1
    if (pollTimerRef.current) clearTimeout(pollTimerRef.current)
  }

  function backToForm() {
    stopPolling()
    setPhase('form')
    setQuote(null)
    setDeclineCode(null)
    setError(null)
  }

  async function requestQuote() {
    setError(null)
    setDeclineCode(null)
    if (!validateQuoteFieldAnswers(fields, inputs)) {
      setError(formatError('invalid_quote_inputs', prodT.quoteError))
      return
    }
    const gen = ++pollGenRef.current
    setPhase('polling')
    try {
      const createRes = await fetch('/api/price-requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ skuId: item.skuId, inputs: compactQuoteFieldAnswers(fields, inputs), locale }),
      })
      const created = await createRes.json().catch(() => ({})) as { id?: string; expiresAt?: string; code?: string }
      if (pollGenRef.current !== gen) return
      if (!createRes.ok || !created.id) {
        setError(formatError(created.code, prodT.quoteError))
        setPhase('form')
        return
      }
      const requestId = created.id
      const expiresAt = Date.parse(created.expiresAt ?? '')

      const poll = async () => {
        if (pollGenRef.current !== gen) return
        if (Date.now() >= expiresAt) { setPhase('expired'); return }
        try {
          const statusRes = await fetch(`/api/price-requests/${encodeURIComponent(requestId)}`, { cache: 'no-store' })
          if (pollGenRef.current !== gen) return
          const status = await statusRes.json().catch(() => null) as (ResellerPriceRequestStatusResponse & { code?: string }) | null
          if (pollGenRef.current !== gen) return
          if (Number.isFinite(expiresAt) && (statusRes.status === 429 || statusRes.status >= 500)) {
            pollTimerRef.current = setTimeout(poll, 3000)
            return
          }
          if (!statusRes.ok || !status) {
            setError(formatError(status?.code, prodT.quoteError))
            setPhase('form')
            return
          }
          if (status.status === 'quoted') {
            setQuote(status.quote)
            setPhase('quoted')
            return
          }
          if (status.status === 'declined') {
            const code = status.code ?? null
            setDeclineCode(code)
            if (code === 'invalid_quote_inputs') {
              setError(formatError(code, prodT.quoteError))
              setPhase('form')
            } else {
              setPhase(fieldForDecline(code, fields) !== undefined ? 'form' : code === 'quote_expired' ? 'expired' : 'declined')
            }
            return
          }
          if (status.status === 'expired') { setPhase('expired'); return }
          pollTimerRef.current = setTimeout(poll, 1500)
        } catch {
          if (pollGenRef.current !== gen) return
          if (Number.isFinite(expiresAt)) { pollTimerRef.current = setTimeout(poll, 3000); return }
          setError(formatError('upstream_unreachable', prodT.quoteError))
          setPhase('form')
        }
      }
      pollTimerRef.current = setTimeout(poll, 600)
    } catch {
      if (pollGenRef.current !== gen) return
      setError(formatError('upstream_unreachable', prodT.quoteError))
      setPhase('form')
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
      <TextInput
        type="email"
        label={prodT.optionalEmailLabel}
        description={prodT.optionalEmailHint}
        placeholder={msgs.orders.emailPlaceholder}
        value={email}
        onChange={event => {
          emailTouchedRef.current = true
          setEmail(event.currentTarget.value)
        }}
        maxLength={254}
        disabled={Boolean(busy)}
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
          {fields.map(field => (
            <div key={field.key} ref={field.key === errorField ? errorGroup : undefined}
              role={field.key === errorField ? 'group' : undefined}
              aria-describedby={field.key === errorField ? fieldErrorId : undefined}>
              <QuoteFormFields
                fields={[field]}
                values={inputs}
                locale={locale}
                disabled={phase !== 'form' || Boolean(busy)}
                onChange={(key, value) => {
                  setInputs(prev => ({ ...prev, [key]: value }))
                  if (key === errorField) setDeclineCode(null)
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
          <NorenCheckoutAmounts total={quoteTotal} currency={quote.currency} reviewed discount={discount} />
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
          <NorenCheckoutAmounts total={fixedTotal} currency={baseCurrency} reviewed={false} calculator discount={discount} />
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
