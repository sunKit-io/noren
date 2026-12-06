'use client'

import Link from 'next/link'
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Alert,
  Anchor,
  Button,
  Group,
  NumberInput,
  Stack,
  Text,
} from '@mantine/core'
import { richTextSchema } from '@misebako/sdk/rich-text'
import type {
  ResellerCatalogItem,
  ResellerLocale,
} from '@misebako/sdk/schemas'
import { DeliveryNote } from '@misebako/ui/delivery-note'
import { useMisebakoMessages } from '@misebako/ui/messages'
import { useExpiryClock } from '@misebako/ui/offer-price'
import { ProductDetailLayout, VariantSelector } from '@misebako/ui/product-detail'
import { ArrowRight, Check } from 'lucide-react'
import { CartItemBadge, useCart } from '@/components/checkout/cart-provider'
import { OfferPriceText } from '@/components/checkout/checkout-amounts'
import { useDisplayPrices } from '@/components/layout/display-currency'
import { useNorenMessages } from '@/i18n/context'
import { CART_MAX_QTY } from '@/shared/cart-codec'
import {
  checkoutPath,
  isAvailableForOrder,
  isConfigurableItem,
  isOfferStale,
  itemDisplayName,
  itemImages,
  itemVariantTitle,
  deliveryKind,
  productUrl,
  quantityLimit,
  splitVariantOptionsAndModes,
} from '@/shared/catalog'
import { StockBadge } from './product-card'
import { ProductGallery } from './product-gallery'

export function ProductDetails({
  variants,
  activeItem,
  locale,
  initialImageId,
}: {
  variants: ResellerCatalogItem[]
  activeItem: ResellerCatalogItem
  locale: ResellerLocale
  initialImageId?: string | null
}) {
  const { add, countFor, hydrated } = useCart()
  const { baseCurrency, currency, missingRate } = useDisplayPrices()
  const deadlines = useMemo(() => [activeItem.priceUntil], [activeItem.priceUntil])
  const nowMs = useExpiryClock(undefined, deadlines)
  const msgs = useNorenMessages()
  const prodT = msgs.product
  const storeT = msgs.storefront
  const cartT = msgs.cart
  const regionT = msgs.region
  const navT = msgs.nav
  const flow = useMisebakoMessages().checkoutFlow

  const inCartCount = countFor(activeItem.skuId)

  const configurable = isConfigurableItem(activeItem)
  const delivery = deliveryKind(activeItem)
  const stale = activeItem.priceUnavailable || (nowMs !== null && isOfferStale(activeItem, nowMs))
  const available = !stale && isAvailableForOrder(activeItem)
  const purchaseReady = hydrated && available
  const maxQty = Math.max(1, quantityLimit(activeItem))

  const [qty, setQty] = useState<number | string>(1)
  const [cartNotice, setCartNotice] = useState<{ color: 'teal' | 'orange'; text: string } | null>(null)

  const prevSkuRef = useRef(activeItem.skuId)
  useEffect(() => {
    if (prevSkuRef.current === activeItem.skuId) return
    prevSkuRef.current = activeItem.skuId
    setQty(1)
    setCartNotice(null)
  }, [activeItem.skuId])

  const title = itemDisplayName(activeItem)
  const images = useMemo(() => itemImages(activeItem), [activeItem])
  const parsedDetails = useMemo(() => richTextSchema.safeParse(activeItem.details), [activeItem.details])
  const { options, modes } = useMemo(
    () => splitVariantOptionsAndModes(variants, activeItem.optionKey ?? activeItem.skuId),
    [variants, activeItem.optionKey, activeItem.skuId],
  )

  const qtyNum = typeof qty === 'number' ? qty : Number(qty)
  const validQty = Number.isInteger(qtyNum) && qtyNum >= 1 && qtyNum <= maxQty
  const qtyOverMax = Number.isFinite(qtyNum) && qtyNum > maxQty
  const cartCap = Math.max(1, Math.min(CART_MAX_QTY, maxQty))
  const cartRemaining = Math.max(0, cartCap - inCartCount)
  const qtyHint = hydrated && inCartCount > 0
    ? (cartRemaining > 0 ? prodT.cartRemaining(cartRemaining, inCartCount) : prodT.cartLimitReached(inCartCount))
    : undefined
  const unitMinorBig = activeItem.retailUnitMinor !== null ? BigInt(activeItem.retailUnitMinor) : null
  const lineTotalBig = unitMinorBig !== null && validQty ? unitMinorBig * BigInt(qtyNum) : null

  function handleAddToCart() {
    if (!available || configurable || !validQty) return
    if (qtyNum > cartRemaining) {
      setCartNotice({
        color: 'orange',
        text: inCartCount === 0
          ? prodT.cartLimit(cartCap)
          : cartRemaining > 0
            ? prodT.cartRemaining(cartRemaining, inCartCount)
            : prodT.cartLimitReached(inCartCount),
      })
      return
    }
    const res = add(activeItem.skuId, qtyNum, maxQty)
    if (res.added > 0) {
      setCartNotice({ color: 'teal', text: prodT.addedToCart })
    } else if (res.reason === 'full') {
      setCartNotice({ color: 'orange', text: cartT.full })
    } else {
      setCartNotice({ color: 'orange', text: prodT.cartLimit(maxQty) })
    }
  }

  const categoryHref = activeItem.categorySlug ? `/products?category=${encodeURIComponent(activeItem.categorySlug)}` : '/products'
  // Sold out with no backorder: show one way back to the catalog instead of controls that can't be used.
  const soldOut = activeItem.availableCount === 0 && !activeItem.allowBackorder
  const breadcrumbs = [
    { label: navT.products, href: '/products' },
    ...(activeItem.categorySlug && activeItem.categoryName
      ? [{ label: activeItem.categoryName, href: categoryHref }]
      : []),
    { label: title },
  ]

  const priceUntilNote = !configurable && !stale && activeItem.priceUntil
    ? storeT.priceValidUntil(
        new Intl.DateTimeFormat(locale, { timeStyle: 'short' }).format(new Date(activeItem.priceUntil)),
      )
    : undefined

  return (
    <>
      <ProductDetailLayout
        LinkComponent={Link}
        breadcrumbs={breadcrumbs}
        notice={stale ? (
          <Alert color="orange" variant="light">
            {prodT.stalePriceNotice}
          </Alert>
        ) : null}
        gallery={
          <ProductGallery
            href={productUrl(activeItem)}
            images={images}
            alt={title}
            locale={locale}
            initialImageId={initialImageId}
          />
        }
        stockBadge={<StockBadge item={activeItem} locale={locale} nowMs={nowMs} />}
        title={title}
        description={activeItem.description}
        selectors={(
          <>
            <VariantSelector
              LinkComponent={Link}
              label={prodT.variant}
              ariaCurrent="true"
              linkProps={{ scroll: false }}
              items={options.map(option => ({
                key: option.skuId,
                label: itemVariantTitle(option),
                href: productUrl(option),
                active: (option.optionKey ?? option.skuId) === (activeItem.optionKey ?? activeItem.skuId),
                unavailable: !isAvailableForOrder(option),
              }))}
            />
            <VariantSelector
              LinkComponent={Link}
              label={prodT.purchaseModeLabel}
              ariaCurrent="page"
              linkProps={{ scroll: false }}
              items={modes.map(modeVariant => ({
                key: modeVariant.skuId,
                label: prodT.fulfillmentMode[modeVariant.fulfillmentMode],
                href: productUrl(modeVariant),
                active: modeVariant.skuId === activeItem.skuId,
                unavailable: !isAvailableForOrder(modeVariant),
              }))}
            />
          </>
        )}
        buyPanel={(
          <Stack gap="md">
            <Stack gap={6}>
              {activeItem.retailUnitMinor !== null ? (
                <OfferPriceText
                  minor={activeItem.retailUnitMinor}
                  compareAtMinor={activeItem.compareAtUnitMinor}
                  size="xl"
                  fw={700}
                  showSavingsBadge
                  priceUntilNote={priceUntilNote}
                />
              ) : (
                <Text size="md" fw={600}>
                  {storeT.dynamicPriceLabel}
                </Text>
              )}

              {delivery && <DeliveryNote kind={delivery}>{prodT.delivery[delivery]}</DeliveryNote>}
            </Stack>

            {soldOut ? (
              <Button component={Link} href={categoryHref} variant="default" w="fit-content">{storeT.viewAll}</Button>
            ) : !configurable ? (
              <Stack gap="sm">
                <Group align="end" justify="space-between" wrap="wrap" gap="md">
                  <NumberInput
                    label={prodT.quantity}
                    min={1}
                    max={maxQty}
                    clampBehavior="none"
                    allowDecimal={false}
                    allowNegative={false}
                    value={qty}
                    disabled={!purchaseReady}
                    maw={320}
                    styles={{ wrapper: { width: 110 } }}
                    inputWrapperOrder={['label', 'input', 'description', 'error']}
                    description={qtyHint}
                    error={qtyOverMax ? prodT.quantityOverMax(maxQty) : undefined}
                    onChange={val => {
                      setQty(val)
                      setCartNotice(null)
                    }}
                  />

                  {validQty && qtyNum > 1 && lineTotalBig !== null && (
                    <Stack gap={2} align="flex-end">
                      <Text size="xs" c="dimmed">{prodT.total}</Text>
                      <OfferPriceText minor={lineTotalBig} size="xl" fw={700} align="flex-end" />
                    </Stack>
                  )}
                </Group>

                <Group grow maw={420}>
                  <Button
                    variant="default"
                    disabled={!purchaseReady || !validQty}
                    onClick={handleAddToCart}
                  >
                    {prodT.addToCart}
                  </Button>
                  {purchaseReady && validQty ? (
                    <Button component={Link} href={checkoutPath(activeItem.skuId, { qty: qtyNum })} rightSection={<ArrowRight size={16} aria-hidden />}>
                      {flow.buy}
                    </Button>
                  ) : (
                    <Button disabled rightSection={<ArrowRight size={16} aria-hidden />}>{flow.buy}</Button>
                  )}
                </Group>

                {cartNotice && (cartNotice.color === 'teal' ? (
                  <Group gap="xs" role="status">
                    <Check size={16} color="var(--mantine-color-teal-text)" aria-hidden="true" />
                    <Text size="sm">{cartNotice.text}</Text>
                    <Anchor component={Link} href="/cart" size="sm" fw={500}>
                      {cartT.viewCart}
                    </Anchor>
                  </Group>
                ) : (
                  <Text size="sm" c="red" role="alert">
                    {cartNotice.text}
                  </Text>
                ))}
              </Stack>
            ) : (
              <Stack gap="sm">
                {purchaseReady ? (
                  <Button component={Link} href={checkoutPath(activeItem.skuId)} w="fit-content" rightSection={<ArrowRight size={16} aria-hidden />}>
                    {activeItem.pricingMode === 'INPUT' ? flow.getQuote : flow.buy}
                  </Button>
                ) : (
                  <Button w="fit-content" disabled rightSection={<ArrowRight size={16} aria-hidden />}>
                    {activeItem.pricingMode === 'INPUT' ? flow.getQuote : flow.buy}
                  </Button>
                )}
                <CartItemBadge locale={locale} skuId={activeItem.skuId} />
              </Stack>
            )}
          </Stack>
        )}
        afterGrid={missingRate ? (
          <Text size="sm" c="dimmed">
            {regionT.missingRate(currency, baseCurrency)}
          </Text>
        ) : null}
        details={parsedDetails.success ? {
          heading: prodT.productDetails,
          content: parsedDetails.data,
          locale,
        } : null}
      />
    </>
  )
}
