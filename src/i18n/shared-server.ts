import type { SharedBuyerMessages } from '@misebako/i18n'
import type { ResellerLocale } from '@misebako/sdk/schemas'

export async function loadSharedBuyerMessages(locale: ResellerLocale): Promise<SharedBuyerMessages> {
  switch (locale) {
    case 'zh-CN':
      return (await import('@misebako/i18n/zh-CN')).zhCN
    case 'zh-HK':
      return (await import('@misebako/i18n/zh-HK')).zhHK
    case 'en-US':
    default:
      return (await import('@misebako/i18n/en-US')).enUS
  }
}
