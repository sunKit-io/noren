import type { MetadataRoute } from 'next'
import { getRequestCatalog } from '@/server/edge-cache'

export const dynamic = 'force-dynamic'

export default async function robots(): Promise<MetadataRoute.Robots> {
  const catalogRes = await getRequestCatalog('en-US')
  const domain = catalogRes.state === 'ok' ? catalogRes.catalog.store.domain : null
  const protocol = domain && (domain.endsWith('.test') || domain.endsWith('.local')) ? 'http' : 'https'
  const origin = domain ? `${protocol}://${domain}` : null

  return {
    rules: [
      {
        userAgent: '*',
        allow: '/',
        disallow: ['/api/', '/orders', '/account', '/cart', '/_noren/'],
      },
    ],
    ...(origin ? { sitemap: `${origin}/sitemap.xml` } : {}),
  }
}
