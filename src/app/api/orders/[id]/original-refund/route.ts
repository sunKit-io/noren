import { resellerOriginalRefundInputSchema } from '@misebako/sdk/schemas'
import { z } from 'zod'
import { jsonUpstreamError, localizedResellerClient, unauthorizedSessionResponse, unconfiguredResponse } from '@/server/route-helpers'
import { readBuyerTokenFromCookieHeader } from '@/server/session-cookies'

const NO_STORE_HEADERS = { 'cache-control': 'private, no-store' }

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
    const result = await client.getBuyerOriginalRefund(id, buyerToken)
    return Response.json(result, { headers: NO_STORE_HEADERS })
  } catch (err) {
    return jsonUpstreamError(err)
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params
  if (!z.uuid().safeParse(id).success) {
    return Response.json({ code: 'invalid_request' }, { status: 400 })
  }
  if (request.headers.get('origin') !== new URL(request.url).origin) {
    return Response.json({ code: 'forbidden' }, { status: 403 })
  }
  const client = await localizedResellerClient(request)
  if (!client) return unconfiguredResponse()

  const buyerToken = readBuyerTokenFromCookieHeader(request.headers.get('cookie'))
  if (!buyerToken) return unauthorizedSessionResponse()

  let raw: unknown
  try {
    raw = await request.json()
  } catch {
    return Response.json({ code: 'invalid_request' }, { status: 400 })
  }
  const parsed = resellerOriginalRefundInputSchema.safeParse(raw)
  if (!parsed.success) {
    return Response.json({ code: 'invalid_request' }, { status: 400 })
  }

  try {
    const result = await client.updateBuyerOriginalRefund(id, parsed.data, buyerToken)
    return Response.json(result, { headers: NO_STORE_HEADERS })
  } catch (err) {
    return jsonUpstreamError(err)
  }
}
