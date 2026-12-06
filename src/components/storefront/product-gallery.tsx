'use client'

import Link from 'next/link'
import type { ResellerLocale, ResellerProductImage } from '@misebako/sdk/schemas'
import { ProductGallery as SharedProductGallery } from '@misebako/ui/product-gallery'
import { norenMessages } from '@/i18n'

export function ProductGallery({
  href,
  images,
  alt,
  locale,
  initialImageId,
}: {
  href: string
  images: readonly ResellerProductImage[]
  alt: string
  locale: ResellerLocale
  initialImageId?: string | null
}) {
  const t = norenMessages[locale].gallery

  return (
    <SharedProductGallery
      href={href}
      title={alt}
      images={images}
      selected={initialImageId}
      mediaTitle={t.title}
      viewImageLabel={t.view}
      LinkComponent={Link}
    />
  )
}
