import { resellerOrderCredentialInputSchema } from '@misebako/sdk/schemas'
import { z } from 'zod'
import { jsonUpstreamError, localizedResellerClient, unauthorizedSessionResponse, unconfiguredResponse } from '@/server/route-helpers'
import { readBuyerTokenFromCookieHeader } from '@/server/session-cookies'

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

  let raw: unknown
  try {
    raw = await request.json()
  } catch {
    return Response.json({ code: 'invalid_request' }, { status: 400 })
  }
  const parsed = resellerOrderCredentialInputSchema.safeParse(raw)
  if (!parsed.success) {
    return Response.json({ code: 'invalid_request' }, { status: 400 })
  }

  try {
    const result = await client.submitOrderCredential(id, parsed.data, buyerToken)
    return Response.json(result)
  } catch (err) {
    return jsonUpstreamError(err)
  }
}
