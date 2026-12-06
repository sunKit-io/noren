import type { Metadata } from 'next'
import Link from 'next/link'
import { Anchor, Box, Group, Stack, Text, Title } from '@mantine/core'
import { mailtoHref } from '@misebako/sdk/schemas'
import { InfoArticleLayout } from '@misebako/ui/info-page'
import { RichContent } from '@misebako/ui/rich-text'
import { norenMessages } from '@/i18n'
import { getRequestCatalog } from '@/server/edge-cache'
import { getServerLocale } from '@/server/request-context'
import { activeSocialLinks } from '@/shared/catalog'

export const dynamic = 'force-dynamic'

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getServerLocale()
  const t = norenMessages[locale].about
  const catalogRes = await getRequestCatalog(locale)
  const custom = catalogRes.state === 'ok' ? catalogRes.catalog.store.aboutPage : null
  return {
    title: custom?.title ?? t.title,
    description: custom?.intro ?? t.subtitle,
  }
}

export default async function AboutPage({
  searchParams,
}: {
  searchParams: Promise<{ locale?: string }>
}) {
  const sp = await searchParams
  const locale = await getServerLocale(sp.locale)
  const t = norenMessages[locale].about
  const catalogRes = await getRequestCatalog(locale)
  const store = catalogRes.state === 'ok' ? catalogRes.catalog.store : null
  const custom = store?.aboutPage ?? null

  const activeSocials = activeSocialLinks(store?.socialLinks)

  return (
    <InfoArticleLayout
      title={custom?.title ?? (store ? `${t.title} - ${store.name}` : t.title)}
      titleLang={custom?.title ? custom.locale : undefined}
      intro={custom?.intro ?? t.subtitle}
      introLang={custom?.intro ? custom.locale : undefined}
      sections={custom?.body ? undefined : t.highlights.map(item => ({ heading: item.title, body: item.body }))}
      footer={(
        <>
          {(store?.supportEmail || activeSocials.length > 0) && (
            <Stack component="section" aria-labelledby="support" align="start" gap="xs">
              <Title order={2} size="h3" id="support">{t.contactHeading}</Title>
              <Text lh={1.7}>{t.contactBody}</Text>
              <Group gap="md" wrap="wrap">
                {store?.supportEmail && (
                  <Anchor href={mailtoHref(store.supportEmail)}>
                    {store.supportEmail}
                  </Anchor>
                )}
                {activeSocials.map(social => (
                  <Anchor key={social.id} href={social.href} target="_blank" rel="external noreferrer">
                    {social.label}
                  </Anchor>
                ))}
              </Group>
            </Stack>
          )}

          <Box>
            <Anchor component={Link} href="/products">
              {norenMessages[locale].storefront.viewAll}
            </Anchor>
          </Box>
        </>
      )}
    >
      {custom?.body ? <RichContent value={custom.body} lang={custom.locale} /> : null}
    </InfoArticleLayout>
  )
}
