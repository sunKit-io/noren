import { isHttpsRequest, normalizeReferralCode } from '@/shared/cookie-names'
import { buildSetReferralCookieHeader } from '@/server/session-cookies'

function buildRedirectResponse(request: Request, headers?: Headers): Response {
  const target = new URL('/products', request.url)
  const out = headers ?? new Headers()
  out.set('Location', target.toString())
  out.set('Referrer-Policy', 'no-referrer')
  out.set('Cache-Control', 'private, no-store')
  return new Response(null, { status: 303, headers: out })
}

export function HEAD(request: Request) {
  return buildRedirectResponse(request)
}

export async function GET(
  request: Request,
  context: { params: Promise<{ code: string }> },
) {
  const { code } = await context.params
  const normalized = normalizeReferralCode(code)
  const headers = new Headers()
  if (normalized) {
    headers.append('Set-Cookie', buildSetReferralCookieHeader(normalized, isHttpsRequest(request)))
  }
  return buildRedirectResponse(request, headers)
}
