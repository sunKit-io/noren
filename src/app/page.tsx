import Link from 'next/link'
import { Button, Group, Stack, Title } from '@mantine/core'
import { ArrowRight } from 'lucide-react'
import { UnavailableView } from '@/components/layout/noren-shell'
import { HelpArticleCards } from '@/components/storefront/help-article-cards'
import { HomeHero } from '@/components/storefront/home-hero'
import { HomeProducts } from '@/components/storefront/product-grid'
import { norenMessages } from '@/i18n'
import { getRequestCatalog, getRequestHelpList } from '@/server/edge-cache'
import { getServerLocale } from '@/server/request-context'

export const dynamic = 'force-dynamic'

export default async function StorefrontPage({
  searchParams,
}: {
  searchParams: Promise<{ locale?: string }>
}) {
  const sp = await searchParams
  const locale = await getServerLocale(sp.locale)
  const [result, helpList] = await Promise.all([
    getRequestCatalog(locale),
    getRequestHelpList(locale),
  ])

  if (result.state !== 'ok') {
    return <UnavailableView locale={locale} reason={result.reason} />
  }

  const featuredGuides = helpList.articles
    .filter(article => article.featuredRank !== null)
    .sort((a, b) => (a.featuredRank ?? Number.MAX_SAFE_INTEGER) - (b.featuredRank ?? Number.MAX_SAFE_INTEGER))
    .slice(0, 6)
  const storeT = norenMessages[locale].storefront

  return (
    <Stack gap="clamp(var(--mantine-spacing-xl), 4vw, 3rem)">
      <HomeHero
        locale={locale}
        store={result.catalog.store}
        categories={result.catalog.categories}
      />
      <HomeProducts catalog={result.catalog} locale={locale} />
      {featuredGuides.length > 0 && (
        <Stack component="section" aria-labelledby="home-guides" gap="md">
          <Group justify="space-between" align="center" wrap="wrap">
            <Title order={2} id="home-guides">
              {storeT.homeGuidesHeading}
            </Title>
            <Button
              component={Link}
              href="/help"
              variant="subtle"
              rightSection={<ArrowRight size={16} aria-hidden="true" />}
            >
              {storeT.allGuides}
            </Button>
          </Group>
          <HelpArticleCards articles={featuredGuides} locale={locale} home />
        </Stack>
      )}
    </Stack>
  )
}
