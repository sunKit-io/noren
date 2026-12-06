import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Anchor, Badge, Box, Breadcrumbs, Divider, Group, Stack, Text, Title } from '@mantine/core'
import { RichContent } from '@misebako/ui/rich-text'
import { HelpArticleCards } from '@/components/storefront/help-article-cards'
import { norenMessages } from '@/i18n'
import { getRequestHelpArticle } from '@/server/edge-cache'
import { getServerLocale } from '@/server/request-context'

export const dynamic = 'force-dynamic'

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>
}): Promise<Metadata> {
  const [{ slug }, locale] = await Promise.all([params, getServerLocale()])
  const detail = await getRequestHelpArticle(decodeURIComponent(slug), locale)
  if (!detail) return {}
  return {
    title: detail.article.title,
    description: detail.article.summary || undefined,
    openGraph: {
      title: detail.article.title,
      description: detail.article.summary || undefined,
      type: 'article',
    },
  }
}

export default async function HelpArticlePage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>
  searchParams: Promise<{ locale?: string }>
}) {
  const [{ slug }, sp] = await Promise.all([params, searchParams])
  const locale = await getServerLocale(sp.locale)
  const detail = await getRequestHelpArticle(decodeURIComponent(slug), locale)
  if (!detail) notFound()

  const { article, related } = detail
  const navT = norenMessages[locale].nav
  const storeT = norenMessages[locale].storefront
  const updated = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(article.updatedAt))

  return (
    <Stack maw="72ch" mx="auto" gap="xl">
      <Breadcrumbs>
        <Anchor component={Link} href="/">{navT.home}</Anchor>
        <Anchor component={Link} href="/help">{navT.help}</Anchor>
        {article.category && (
          <Anchor component={Link} href={`/help?category=${encodeURIComponent(article.category.slug)}`}>
            {article.category.name}
          </Anchor>
        )}
      </Breadcrumbs>

      <Stack component="article" gap="md" lang={article.locale}>
        <Group gap="xs" align="center">
          {article.category && (
            <Badge variant="light" color="gray">{article.category.name}</Badge>
          )}
          <Text size="xs" c="dimmed" suppressHydrationWarning>
            {storeT.updatedOn(updated)}
          </Text>
        </Group>
        <Title order={1}>{article.title}</Title>
        {article.summary && (
          <Text c="dimmed" size="lg" lh={1.6}>
            {article.summary}
          </Text>
        )}
        <Divider />
        <Box maw="72ch">
          <RichContent value={article.body} lang={article.locale} />
        </Box>
      </Stack>

      {related.length > 0 && (
        <>
          <Divider />
          <Stack gap="md">
            <Title order={2} size="h4">{storeT.relatedGuidesHeading}</Title>
            <HelpArticleCards articles={related} locale={locale} />
          </Stack>
        </>
      )}
    </Stack>
  )
}
