import { jsonUpstreamError, requireResellerClient, unconfiguredResponse } from '@/server/route-helpers'
import { readBuyerTokenFromCookieHeader } from '@/server/session-cookies'

export async function GET(request: Request) {
  const buyerToken = readBuyerTokenFromCookieHeader(request.headers.get('cookie'))
  if (!buyerToken) {
    return Response.json({ code: 'session_expired' }, { status: 401 })
  }
  const client = requireResellerClient()
  if (!client) return unconfiguredResponse()

  try {
    const config = await client.getBuyerPhoneConfig(buyerToken)
    return Response.json(config)
  } catch (err) {
    return jsonUpstreamError(err)
  }
}
