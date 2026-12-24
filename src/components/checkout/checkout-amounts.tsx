'use client'

import type { ReactNode } from 'react'
import type { TextProps } from '@mantine/core'
import {
  CheckoutAmounts,
  QuoteSummaryCard,
  type CheckoutAmountsDiscount,
  type CheckoutAmountsRate,
} from '@misebako/ui/checkout-amounts'
import { OfferPrice } from '@misebako/ui/offer-price'
import { useDisplayPrices } from '@/components/layout/display-currency'

export function OfferPriceText({
  minor,
  compareAtMinor,
  currency,
  size = 'lg',
  fw = 700,
  align = 'flex-start',
  truncate = false,
  showBaseWhenConverted = true,
  showSavingsBadge = false,
  priceUntilNote,
  ...rest
}: {
  minor: string | bigint
  compareAtMinor?: string | bigint | null
  currency?: string
  align?: 'flex-start' | 'flex-end'
  truncate?: boolean
  showBaseWhenConverted?: boolean
  showSavingsBadge?: boolean
  priceUntilNote?: ReactNode
} & Omit<TextProps, 'children'>) {
  const { locale, baseCurrency, activeRate } = useDisplayPrices()
  const targetCurrency = currency ?? baseCurrency
  const rate: CheckoutAmountsRate | null = targetCurrency === baseCurrency && activeRate
    ? { currency: activeRate.currency, factorE8: activeRate.factorE8, rounding: activeRate.rounding }
    : null

  return (
    <OfferPrice
      minor={minor}
      compareAtMinor={compareAtMinor}
      currency={targetCurrency}
      locale={locale}
      rate={rate}
      size={size}
      fw={fw}
      align={align}
      truncate={truncate}
      showBaseWhenConverted={showBaseWhenConverted}
      showSavingsBadge={showSavingsBadge}
      priceUntilNote={priceUntilNote}
      {...rest}
    />
  )
}

export function NorenCheckoutAmounts({
  total,
  currency,
  reviewed,
  calculator = false,
  discounts,
}: {
  total: bigint | null
  currency: string
  reviewed: boolean
  calculator?: boolean
  /** Every discount applied to the total, one row each. */
  discounts?: readonly CheckoutAmountsDiscount[]
}) {
  const { locale, activeRate } = useDisplayPrices()
  const rate: CheckoutAmountsRate | null = activeRate
    ? { currency: activeRate.currency, factorE8: activeRate.factorE8, rounding: activeRate.rounding }
    : null

  return (
    <CheckoutAmounts
      total={total}
      currency={currency}
      locale={locale}
      reviewed={reviewed}
      calculator={calculator}
      rate={rate}
      discounts={discounts}
    />
  )
}

export function NorenQuoteSummaryCard({
  backorder,
  cartLabel,
  accountMask,
  eligibilitySummary,
  expiryText,
  total,
  currency,
  discounts,
}: {
  backorder?: boolean
  cartLabel?: string | null
  accountMask?: string | null
  eligibilitySummary?: string | null
  expiryText: string
  total: bigint
  currency: string
  /** Every discount applied to the total, one row each. */
  discounts?: readonly CheckoutAmountsDiscount[]
}) {
  const { locale, activeRate } = useDisplayPrices()
  const rate: CheckoutAmountsRate | null = activeRate
    ? { currency: activeRate.currency, factorE8: activeRate.factorE8, rounding: activeRate.rounding }
    : null

  return (
    <QuoteSummaryCard
      backorder={backorder}
      cartLabel={cartLabel}
      accountMask={accountMask}
      eligibilitySummary={eligibilitySummary}
      expiryText={expiryText}
      amounts={{
        total,
        currency,
        locale,
        reviewed: true,
        rate,
        discounts,
      }}
    />
  )
}
