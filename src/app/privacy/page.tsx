import type { Metadata } from 'next'
import { Anchor, Stack, Title } from '@mantine/core'
import { mailtoHref } from '@misebako/sdk/schemas'
import { InfoArticleLayout } from '@misebako/ui/info-page'
import { RichContent } from '@misebako/ui/rich-text'
import { norenMessages } from '@/i18n'
import { getRequestCatalog } from '@/server/edge-cache'
import { getServerLocale } from '@/server/request-context'

export const dynamic = 'force-dynamic'

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getServerLocale()
  const t = norenMessages[locale].privacy
  const catalogRes = await getRequestCatalog(locale)
  const custom = catalogRes.state === 'ok' ? catalogRes.catalog.store.privacyPage : null
  return {
    title: custom?.title ?? t.title,
    description: custom?.intro ?? t.subtitle,
  }
}

export default async function PrivacyPage({
  searchParams,
}: {
  searchParams: Promise<{ locale?: string }>
}) {
  const sp = await searchParams
  const locale = await getServerLocale(sp.locale)
  const t = norenMessages[locale].privacy
  const catalogRes = await getRequestCatalog(locale)
  const store = catalogRes.state === 'ok' ? catalogRes.catalog.store : null
  const custom = store?.privacyPage ?? null

  return (
    <InfoArticleLayout
      title={custom?.title ?? t.title}
      titleLang={custom?.title ? custom.locale : undefined}
      intro={custom?.intro ?? t.subtitle}
      introLang={custom?.intro ? custom.locale : undefined}
      sections={custom?.body ? undefined : t.sections.map(section => ({ heading: section.title, body: section.body }))}
      footer={store?.supportEmail ? (
        <Stack component="section" aria-labelledby="contact" align="start" gap="xs">
          <Title order={2} size="h3" id="contact">{t.contactHeading}</Title>
          <Anchor href={mailtoHref(store.supportEmail)}>
            {store.supportEmail}
          </Anchor>
        </Stack>
      ) : null}
    >
      {custom?.body ? <RichContent value={custom.body} lang={custom.locale} /> : null}
    </InfoArticleLayout>
  )
}
