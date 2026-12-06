import { resellerPromoPreviewInputSchema } from '@misebako/sdk/schemas'
import { jsonUpstreamError, requireResellerClient, unconfiguredResponse } from '@/server/route-helpers'
import { readBuyerTokenFromCookieHeader, readQuoteSessionFromRequest } from '@/server/session-cookies'

export async function POST(request: Request) {
  const client = requireResellerClient()
  if (!client) return unconfiguredResponse()

  let raw: unknown
  try {
    raw = await request.json()
  } catch {
    return Response.json({ code: 'invalid_request' }, { status: 400 })
  }

  const buyerToken = readBuyerTokenFromCookieHeader(request.headers.get('cookie'))
  const parsed = resellerPromoPreviewInputSchema.safeParse({
    ...(raw && typeof raw === 'object' ? raw : {}),
    ...(buyerToken ? { buyerToken } : {}),
  })
  if (!parsed.success) {
    return Response.json({ code: 'invalid_request' }, { status: 400 })
  }

  const quoteSession = readQuoteSessionFromRequest(request) ?? undefined
  try {
    const result = await client.previewPromo(parsed.data, quoteSession)
    return Response.json(result)
  } catch (err) {
    return jsonUpstreamError(err)
  }
}
