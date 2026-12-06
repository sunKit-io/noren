import type { Metadata } from 'next'
import { UnavailableView } from '@/components/layout/noren-shell'
import { norenMessages } from '@/i18n'
import { getRequestCatalog } from '@/server/edge-cache'
import { getServerLocale, getServerPreferences } from '@/server/request-context'
import { CartClient } from './cart-client'

export const dynamic = 'force-dynamic'

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getServerLocale()
  return { title: norenMessages[locale].cart.title }
}

export default async function CartPage({
  searchParams,
}: {
  searchParams: Promise<{ locale?: string }>
}) {
  const sp = await searchParams
  const prefs = await getServerPreferences(sp.locale)
  const result = await getRequestCatalog(prefs.locale)

  if (result.state !== 'ok') {
    return <UnavailableView locale={prefs.locale} reason={result.reason} />
  }

  const cartCatalog = {
    store: {
      ...result.catalog.store,
      notice: null,
      supportEmail: null,
      socialLinks: {},
      hero: null,
      iconUrl: null,
      aboutPage: null,
      privacyPage: null,
      faq: null,
      displayRates: [],
    },
    categories: [],
    items: result.catalog.items.map(item => ({
      ...item,
      description: '',
      details: null,
      images: item.images.slice(0, 1),
    })),
  }

  return (
    <CartClient
      catalog={cartCatalog}
      locale={prefs.locale}
      initialReferralCode={prefs.initialReferralCode}
    />
  )
}
