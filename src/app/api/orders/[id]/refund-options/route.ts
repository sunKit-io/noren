import { z } from 'zod'
import { jsonUpstreamError, localizedResellerClient, unauthorizedSessionResponse, unconfiguredResponse } from '@/server/route-helpers'
import { readBuyerTokenFromCookieHeader } from '@/server/session-cookies'

/** Which delivered items the buyer can still refund, with each item's state and amount. */
export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params
  if (!z.uuid().safeParse(id).success) {
    return Response.json({ code: 'invalid_request' }, { status: 400 })
  }
  const client = await localizedResellerClient(request)
  if (!client) return unconfiguredResponse()

  const buyerToken = readBuyerTokenFromCookieHeader(request.headers.get('cookie'))
  if (!buyerToken) return unauthorizedSessionResponse()

  try {
    return Response.json(await client.getBuyerRefundOptions(id, buyerToken))
  } catch (err) {
    return jsonUpstreamError(err)
  }
}
