import { ResellerClientError } from '@misebako/sdk/client'
import { resellerAuthLogoutInputSchema } from '@misebako/sdk/schemas'
import { jsonUpstreamError, requireResellerClient } from '@/server/route-helpers'
import { buildClearBuyerCookieHeaders, readBuyerTokenFromCookieHeader } from '@/server/session-cookies'
import { isHttpsRequest } from '@/shared/cookie-names'

export async function POST(request: Request) {
  let rawBody: unknown = {}
  const text = await request.text()
  if (text.trim()) {
    try {
      rawBody = JSON.parse(text)
    } catch {
      return Response.json({ code: 'invalid_request' }, { status: 400 })
    }
  }
  const parsed = resellerAuthLogoutInputSchema.safeParse(rawBody)
  if (!parsed.success) {
    return Response.json({ code: 'invalid_request' }, { status: 400 })
  }

  const buyerToken = readBuyerTokenFromCookieHeader(request.headers.get('cookie'))
  const client = requireResellerClient()
  let signedOut = parsed.data.scope === 'current' || parsed.data.scope === 'all'
  let revokedCount = 0

  if (buyerToken && client) {
    try {
      const res = await client.logoutBuyerSession(buyerToken, parsed.data)
      signedOut = res.signedOut
      revokedCount = res.revokedCount
    } catch (err) {
      if (err instanceof ResellerClientError && err.status === 401) {
        signedOut = true
      } else if (err instanceof ResellerClientError && err.status < 500) {
        return jsonUpstreamError(err)
      }
    }
  }

  const headers = new Headers()
  if (signedOut) {
    for (const cookieHeader of buildClearBuyerCookieHeaders(isHttpsRequest(request))) {
      headers.append('Set-Cookie', cookieHeader)
    }
  }

  return Response.json({ signedOut, revokedCount }, { status: 200, headers })
}
