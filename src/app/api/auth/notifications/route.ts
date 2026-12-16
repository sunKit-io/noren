import { resellerBuyerNotificationUpdateInputSchema } from '@misebako/sdk/schemas'
import { jsonUpstreamError, requireResellerClient, unauthorizedSessionResponse, unconfiguredResponse } from '@/server/route-helpers'
import { readBuyerTokenFromCookieHeader } from '@/server/session-cookies'

export async function GET(request: Request) {
  const buyerToken = readBuyerTokenFromCookieHeader(request.headers.get('cookie'))
  if (!buyerToken) return unauthorizedSessionResponse()
  const client = requireResellerClient()
  if (!client) return unconfiguredResponse()
  try {
    return Response.json(await client.getBuyerNotifications(buyerToken), { headers: { 'Cache-Control': 'private, no-store' } })
  } catch (err) {
    return jsonUpstreamError(err)
  }
}

export async function POST(request: Request) {
  const buyerToken = readBuyerTokenFromCookieHeader(request.headers.get('cookie'))
  if (!buyerToken) return unauthorizedSessionResponse()
  const client = requireResellerClient()
  if (!client) return unconfiguredResponse()

  const parsed = resellerBuyerNotificationUpdateInputSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return Response.json({ code: 'invalid_request' }, { status: 400 })
  try {
    return Response.json(await client.updateBuyerNotification(buyerToken, parsed.data))
  } catch (err) {
    return jsonUpstreamError(err)
  }
}
