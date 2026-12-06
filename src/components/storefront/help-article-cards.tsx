'use client'

import Link from 'next/link'
import type { ResellerHelpArticleSummary, ResellerLocale } from '@misebako/sdk/schemas'
import { HelpArticleCards as SharedHelpArticleCards } from '@misebako/ui/catalog'
import { norenMessages } from '@/i18n'

export function HelpArticleCards({
  articles,
  locale,
  home = false,
}: {
  articles: ResellerHelpArticleSummary[]
  locale: ResellerLocale
  home?: boolean
}) {
  const t = norenMessages[locale].storefront
  return (
    <SharedHelpArticleCards
      LinkComponent={Link}
      articles={articles}
      locale={locale}
      labels={{ featuredBadge: t.featuredBadge, readMore: t.readMore }}
      home={home}
    />
  )
}
