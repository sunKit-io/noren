import { jsonUpstreamError, requireResellerClient, unconfiguredResponse } from '@/server/route-helpers'
import { buildClearBuyerCookieHeaders, buildSetBuyerCookieHeader, readBuyerTokenFromCookieHeader } from '@/server/session-cookies'
import { isHttpsRequest } from '@/shared/cookie-names'
import { ResellerClientError } from '@misebako/sdk/client'

export async function POST(request: Request) {
  const buyerToken = readBuyerTokenFromCookieHeader(request.headers.get('cookie'))
  if (!buyerToken) {
    return Response.json({ code: 'session_expired' }, { status: 401 })
  }
  const client = requireResellerClient()
  if (!client) return unconfiguredResponse()

  try {
    const result = await client.rememberBuyerSession(buyerToken)
    const headers = new Headers()
    headers.set('Set-Cookie', buildSetBuyerCookieHeader(buyerToken, result.expiresAt, isHttpsRequest(request)))
    return Response.json(result, { status: 200, headers })
  } catch (err) {
    if (err instanceof ResellerClientError && err.status === 401) {
      const headers = new Headers()
      for (const cookieHeader of buildClearBuyerCookieHeaders(isHttpsRequest(request))) {
        headers.append('Set-Cookie', cookieHeader)
      }
      return Response.json({ code: err.code }, { status: 401, headers })
    }
    return jsonUpstreamError(err, 'remember_failed')
  }
}
