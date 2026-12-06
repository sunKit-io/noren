import type { Metadata } from 'next'
import { norenMessages } from '@/i18n'
import { getRequestCatalog, getRequestHelpList } from '@/server/edge-cache'
import { getServerLocale } from '@/server/request-context'
import { HelpClient } from './help-client'

export const dynamic = 'force-dynamic'

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getServerLocale()
  return { title: norenMessages[locale].help.title }
}

export default async function HelpPage({
  searchParams,
}: {
  searchParams: Promise<{ locale?: string; category?: string; topic?: string; q?: string }>
}) {
  const sp = await searchParams
  const locale = await getServerLocale(sp.locale)
  const [catalogRes, helpList] = await Promise.all([
    getRequestCatalog(locale),
    getRequestHelpList(locale),
  ])
  const store = catalogRes.state === 'ok' ? catalogRes.catalog.store : null

  return (
    <HelpClient
      locale={locale}
      store={store}
      articles={helpList.articles}
      articleCategories={helpList.categories}
      initialCategory={sp.category ?? sp.topic ?? null}
      initialQuery={sp.q ?? ''}
    />
  )
}
