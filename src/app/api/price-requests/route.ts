import { resellerPriceRequestCreateInputSchema } from '@misebako/sdk/schemas'
import { jsonUpstreamError, requireResellerClient, unconfiguredResponse } from '@/server/route-helpers'
import { getOrCreateQuoteSession } from '@/server/session-cookies'

export async function POST(request: Request) {
  const client = requireResellerClient()
  if (!client) return unconfiguredResponse()

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return Response.json({ code: 'invalid_request' }, { status: 400 })
  }

  const parsed = resellerPriceRequestCreateInputSchema.safeParse(body)
  if (!parsed.success) {
    return Response.json({ code: 'invalid_request' }, { status: 400 })
  }

  const { token, setCookieHeader } = getOrCreateQuoteSession(request)
  try {
    const result = await client.createPriceRequest(parsed.data, token, { skipInputValidation: true })
    const headers = new Headers()
    if (setCookieHeader) headers.set('Set-Cookie', setCookieHeader)
    return Response.json(result, { status: 202, headers })
  } catch (err) {
    return jsonUpstreamError(err)
  }
}
