import { ResellerClientError } from '@misebako/sdk/client'
import { requireResellerClient } from '@/server/route-helpers'
import { buildClearBuyerCookieHeaders, readBuyerTokenFromCookieHeader } from '@/server/session-cookies'
import { isHttpsRequest } from '@/shared/cookie-names'

export async function GET(request: Request) {
  const buyerToken = readBuyerTokenFromCookieHeader(request.headers.get('cookie'))
  if (!buyerToken) {
    return Response.json({ authenticated: false, session: null })
  }
  const client = requireResellerClient()
  if (!client) {
    return Response.json({ authenticated: false, session: null })
  }

  try {
    const session = await client.getBuyerSession(buyerToken)
    return Response.json({ authenticated: true, session })
  } catch (err) {
    if (err instanceof ResellerClientError && err.status === 401) {
      const headers = new Headers()
      for (const cookieHeader of buildClearBuyerCookieHeaders(isHttpsRequest(request))) {
        headers.append('Set-Cookie', cookieHeader)
      }
      return Response.json({ authenticated: false, session: null }, { status: 200, headers })
    }
    return Response.json({ authenticated: false, session: null })
  }
}
