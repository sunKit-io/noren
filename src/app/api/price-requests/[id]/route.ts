import { z } from 'zod'
import { jsonUpstreamError, requireResellerClient, unconfiguredResponse } from '@/server/route-helpers'
import { readQuoteSessionFromRequest } from '@/server/session-cookies'

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params
  if (!z.uuid().safeParse(id).success) {
    return Response.json({ code: 'invalid_request' }, { status: 400 })
  }
  const client = requireResellerClient()
  if (!client) return unconfiguredResponse()

  const quoteSession = readQuoteSessionFromRequest(request)
  if (!quoteSession) {
    return Response.json({ code: 'quote_expired' }, { status: 404 })
  }

  try {
    const result = await client.getPriceRequest(id, quoteSession)
    return Response.json(result)
  } catch (err) {
    return jsonUpstreamError(err)
  }
}
