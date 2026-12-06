import type { Metadata } from 'next'
import { ResellerClientError } from '@misebako/sdk/client'
import type { ResellerBuyerProfileResponse } from '@misebako/sdk/schemas'
import { norenMessages } from '@/i18n'
import { getRequestCatalog } from '@/server/edge-cache'
import { getResellerClient } from '@/server/env'
import { getServerLocale } from '@/server/request-context'
import { readBuyerToken } from '@/server/session-cookies'
import { AccountClient } from './account-client'

export const dynamic = 'force-dynamic'

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getServerLocale()
  return { title: norenMessages[locale].account.title }
}

export default async function AccountPage({
  searchParams,
}: {
  searchParams: Promise<{ locale?: string; next?: string; grant?: string }>
}) {
  const sp = await searchParams
  const locale = await getServerLocale(sp.locale)
  const [catalogRes, buyerToken] = await Promise.all([getRequestCatalog(locale), readBuyerToken()])
  const rawStore = catalogRes.state === 'ok' ? catalogRes.catalog.store : null
  const store = rawStore
    ? {
        ...rawStore,
        notice: null,
        supportEmail: null,
        socialLinks: {},
        hero: null,
        iconUrl: null,
        aboutPage: null,
        privacyPage: null,
        faq: null,
        displayRates: [],
      }
    : null

  let initialSession: ResellerBuyerProfileResponse | null = null
  if (buyerToken && !sp.grant) {
    const client = getResellerClient()
    if (client) {
      try {
        initialSession = await client.getBuyerSession(buyerToken)
      } catch (err) {
        if (!(err instanceof ResellerClientError && err.status === 401)) {
          // Graceful degradation if upstream temporarily unavailable
          initialSession = null
        }
      }
    }
  }

  return (
    <AccountClient
      locale={locale}
      store={store}
      initialSession={initialSession}
      initialGrant={sp.grant ?? null}
      nextPath={sp.next ?? null}
    />
  )
}
