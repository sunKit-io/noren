'use client'

import type { ResellerLocale } from '@misebako/sdk/schemas'
import { AppearanceMenu as SharedAppearanceMenu } from '@misebako/ui/appearance-menu'

export function AppearanceMenu({ locale: _locale }: { locale?: ResellerLocale }) {
  return <SharedAppearanceMenu />
}
