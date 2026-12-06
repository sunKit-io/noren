import { resellerBuyerProfileUpdateInputSchema } from '@misebako/sdk/schemas'
import type { z } from 'zod'
import { jsonUpstreamError, requireResellerClient, unconfiguredResponse } from '@/server/route-helpers'
import { readBuyerTokenFromCookieHeader } from '@/server/session-cookies'

export async function POST(request: Request) {
  const buyerToken = readBuyerTokenFromCookieHeader(request.headers.get('cookie'))
  if (!buyerToken) {
    return Response.json({ code: 'session_expired' }, { status: 401 })
  }
  const client = requireResellerClient()
  if (!client) return unconfiguredResponse()

  let body: z.infer<typeof resellerBuyerProfileUpdateInputSchema>
  try {
    const parsed = resellerBuyerProfileUpdateInputSchema.safeParse(await request.json())
    if (!parsed.success) {
      return Response.json({ code: 'invalid_name' }, { status: 400 })
    }
    body = parsed.data
  } catch {
    return Response.json({ code: 'invalid_request' }, { status: 400 })
  }

  try {
    const result = await client.updateBuyerProfile(buyerToken, body)
    return Response.json(result)
  } catch (err) {
    return jsonUpstreamError(err)
  }
}
