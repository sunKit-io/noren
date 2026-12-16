import { jsonUpstreamError, localizedResellerClient, unauthorizedSessionResponse, unconfiguredResponse } from '@/server/route-helpers'
import { readBuyerTokenFromCookieHeader } from '@/server/session-cookies'
import { ordersQuery } from '@/shared/order-history'

export async function GET(request: Request) {
  const client = await localizedResellerClient(request)
  if (!client) return unconfiguredResponse()

  const buyerToken = readBuyerTokenFromCookieHeader(request.headers.get('cookie'))
  if (!buyerToken) return unauthorizedSessionResponse()

  const params = new URL(request.url).searchParams
  const query = ordersQuery({ status: params.get('status'), page: params.get('page'), orderId: params.get('orderId'), q: params.get('q') })
  try {
    const result = await client.listBuyerOrders(buyerToken, { tab: query.tab, page: query.page, order: query.orderId, q: query.q })
    return Response.json(result, { headers: { 'Cache-Control': 'private, no-store' } })
  } catch (err) {
    return jsonUpstreamError(err)
  }
}
