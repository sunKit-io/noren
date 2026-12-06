import type { MetadataRoute } from 'next'
import { getRequestCatalog, getRequestHelpList } from '@/server/edge-cache'
import { productUrl, representatives } from '@/shared/catalog'

export const dynamic = 'force-dynamic'

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [catalogRes, helpList] = await Promise.all([
    getRequestCatalog('en-US'),
    getRequestHelpList('en-US'),
  ])

  const domain = catalogRes.state === 'ok' ? catalogRes.catalog.store.domain : 'example.invalid'
  const protocol = domain.endsWith('.test') || domain.endsWith('.local') ? 'http' : 'https'
  const origin = `${protocol}://${domain}`
  const now = new Date()

  const entries: MetadataRoute.Sitemap = [
    { url: `${origin}/`, lastModified: now, changeFrequency: 'hourly', priority: 1.0 },
    { url: `${origin}/products`, lastModified: now, changeFrequency: 'hourly', priority: 0.9 },
    { url: `${origin}/help`, lastModified: now, changeFrequency: 'daily', priority: 0.7 },
    { url: `${origin}/about`, lastModified: now, changeFrequency: 'monthly', priority: 0.4 },
    { url: `${origin}/privacy`, lastModified: now, changeFrequency: 'monthly', priority: 0.3 },
  ]

  if (catalogRes.state === 'ok') {
    for (const item of representatives(catalogRes.catalog.items)) {
      entries.push({
        url: `${origin}${productUrl(item)}`,
        lastModified: now,
        changeFrequency: 'hourly',
        priority: 0.8,
      })
    }
  }

  for (const article of helpList.articles) {
    entries.push({
      url: `${origin}/help/${encodeURIComponent(article.slug)}`,
      lastModified: new Date(article.updatedAt),
      changeFrequency: 'weekly',
      priority: 0.6,
    })
  }

  return entries
}
