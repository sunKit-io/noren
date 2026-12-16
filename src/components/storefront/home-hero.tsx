'use client'

import Link from 'next/link'
import type { ResellerCatalogCategory, ResellerPublicInfo } from '@misebako/sdk/schemas'
import { HomeHero as SharedHomeHero } from '@misebako/ui/home-hero'

export function HomeHero({
  store,
  categories,
}: {
  store?: ResellerPublicInfo
  categories: readonly ResellerCatalogCategory[]
}) {
  return (
    <SharedHomeHero
      LinkComponent={Link}
      title={store?.name}
      override={store?.hero}
      categories={categories}
    />
  )
}
