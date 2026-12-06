const cartMarker = 'cartCheckoutId'
const allowedHttpsPorts = new Set([443, 2053, 2083, 2087, 2096, 8443])

function sameSiteReturnUrl(domain: string, candidate?: string): URL {
  const allowHttp = process.env.NODE_ENV !== 'production' && (domain.endsWith('.test') || domain.endsWith('.local'))
  const fallback = new URL(`${allowHttp ? 'http' : 'https'}://${domain}/orders`)
  if (!candidate) return fallback
  try {
    const url = new URL(candidate)
    const allowedScheme = url.protocol === 'https:' || (allowHttp && url.protocol === 'http:')
    const allowedPort = allowHttp || !url.port || allowedHttpsPorts.has(Number(url.port))
    return allowedScheme && allowedPort && !url.username && !url.password && url.hostname.toLowerCase() === domain.toLowerCase()
      ? url
      : fallback
  } catch {
    return fallback
  }
}

function isCartMarker(field: string): boolean {
  const [name] = field.split('=', 1)
  try {
    return decodeURIComponent(name) === cartMarker
  } catch {
    return false
  }
}

export function resolveCheckoutReturnUrl(domain: string, candidate?: string, cartCheckoutId?: string): string {
  const url = sameSiteReturnUrl(domain, candidate)
  if (!cartCheckoutId && !url.searchParams.has(cartMarker)) return url.href
  const fields = url.search ? url.search.slice(1).split('&').filter(field => !isCartMarker(field)) : []
  if (cartCheckoutId) fields.push(`${cartMarker}=${encodeURIComponent(cartCheckoutId)}`)
  url.search = fields.length ? `?${fields.join('&')}` : ''
  return url.href
}
