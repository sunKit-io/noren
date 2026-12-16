import { z } from 'zod'
import { jsonUpstreamError, localizedResellerClient, unauthorizedSessionResponse, unconfiguredResponse } from '@/server/route-helpers'
import { readBuyerTokenFromCookieHeader } from '@/server/session-cookies'

// Chosen delivered items (zero-based); no body refunds every item not refunded yet.
const refundBody = z.strictObject({ items: z.array(z.int().min(0).max(99)).min(1).max(100).optional() })

export async function POST(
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

  const text = await request.text().catch(() => '')
  let raw: unknown
  try {
    raw = text.trim() ? JSON.parse(text) : {}
  } catch {
    return Response.json({ code: 'invalid_request' }, { status: 400 })
  }
  const body = refundBody.safeParse(raw)
  if (!body.success) return Response.json({ code: 'invalid_request' }, { status: 400 })

  try {
    const result = await client.refundBuyerOrder(id, buyerToken, body.data.items)
    return Response.json(result)
  } catch (err) {
    return jsonUpstreamError(err)
  }
}
