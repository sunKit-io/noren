import { resellerAuthExchangeInputSchema } from '@misebako/sdk/schemas'
import { jsonUpstreamError, requireResellerClient, unconfiguredResponse } from '@/server/route-helpers'
import { buildSetBuyerCookieHeader } from '@/server/session-cookies'
import { isHttpsRequest } from '@/shared/cookie-names'

export async function POST(request: Request) {
  const client = requireResellerClient()
  if (!client) return unconfiguredResponse()

  let grant: string
  try {
    const parsed = resellerAuthExchangeInputSchema.safeParse(await request.json())
    if (!parsed.success) {
      return Response.json({ code: 'invalid_verification' }, { status: 400 })
    }
    grant = parsed.data.grant
  } catch {
    return Response.json({ code: 'invalid_verification' }, { status: 400 })
  }

  try {
    const session = await client.exchangeBuyerGrant(grant)
    const headers = new Headers()
    headers.set('Set-Cookie', buildSetBuyerCookieHeader(session.buyerToken, session.expiresAt, isHttpsRequest(request)))
    return Response.json(
      { authenticated: true, email: session.email, expiresAt: session.expiresAt },
      { status: 200, headers },
    )
  } catch (err) {
    return jsonUpstreamError(err, 'exchange_failed')
  }
}
