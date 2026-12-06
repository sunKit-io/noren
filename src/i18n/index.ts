import { formatBuyerError } from '@misebako/i18n/overlay'
import type { ResellerLocale } from '@misebako/sdk/schemas'
import { enUSMessages } from './en-US'
import type { NorenMessages } from './types'
import { zhCNMessages } from './zh-CN'
import { zhHKMessages } from './zh-HK'

export { localeLabels, normalizeLocale, resolveRequestLocale, supportedLocales } from './locale'
export type { HelpFaqItem, NorenMessages } from './types'

export const norenMessages: Record<ResellerLocale, NorenMessages> = {
  'zh-CN': zhCNMessages,
  'zh-HK': zhHKMessages,
  'en-US': enUSMessages,
}

export function localizedNorenError(locale: ResellerLocale, code: string | undefined | null, fallback: string): string {
  return formatBuyerError(norenMessages[locale].errors, code, fallback)
}
