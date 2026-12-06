import { jsonUpstreamError, localizedResellerClient, unauthorizedSessionResponse, unconfiguredResponse } from '@/server/route-helpers'
import { readBuyerTokenFromCookieHeader } from '@/server/session-cookies'

export async function GET(request: Request) {
  const client = await localizedResellerClient(request)
  if (!client) return unconfiguredResponse()

  const buyerToken = readBuyerTokenFromCookieHeader(request.headers.get('cookie'))
  if (!buyerToken) return unauthorizedSessionResponse()

  const orderId = new URL(request.url).searchParams.get('orderId')?.trim() || undefined
  try {
    const result = await client.listBuyerOrders(buyerToken, orderId ? { q: orderId } : undefined)
    return Response.json(result, { headers: { 'Cache-Control': 'private, no-store' } })
  } catch (err) {
    return jsonUpstreamError(err)
  }
}
