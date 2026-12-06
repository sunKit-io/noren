'use client'

import Link from 'next/link'
import type { ResellerCatalogCategory, ResellerLocale, ResellerPublicInfo } from '@misebako/sdk/schemas'
import { HomeHero as SharedHomeHero } from '@misebako/ui/home-hero'
import { norenMessages } from '@/i18n'

export function HomeHero({
  locale,
  store,
  categories,
}: {
  locale: ResellerLocale
  store?: ResellerPublicInfo
  categories: readonly ResellerCatalogCategory[]
}) {
  const t = norenMessages[locale].storefront
  const hero = store?.hero
  const highlights = { bullets: hero?.bullets ?? t.heroBullets, bulletsHeading: t.heroBulletsHeading }

  return (
    <SharedHomeHero
      LinkComponent={Link}
      eyebrow={hero?.eyebrow || t.heroEyebrow}
      title={store?.name || t.heroTitle}
      highlight={hero?.highlight || t.heroHighlight}
      description={hero?.description || t.heroSubtitle}
      {...highlights}
      primaryCta={t.viewAll}
      secondaryCta={t.heroSecondaryCta}
      panelTitle={t.heroPanelTitle}
      searchPlaceholder={t.searchPlaceholder}
      searchButtonLabel={t.searchAction}
      searchFormAction="/products"
      categoriesHeading={t.categories}
      allProductsChip={t.allCategories}
      categories={categories}
    />
  )
}
