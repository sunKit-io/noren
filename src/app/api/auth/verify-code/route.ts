import { resellerLocales } from '@misebako/sdk/schemas'
import { z } from 'zod'
import { getCachedCatalog } from '@/server/edge-cache'
import { extractClientIp, jsonUpstreamError, requireResellerClient, unconfiguredResponse } from '@/server/route-helpers'
import { buildSetBuyerCookieHeader } from '@/server/session-cookies'
import { isHttpsRequest } from '@/shared/cookie-names'

const requestSchema = z.strictObject({
  resellerId: z.uuid().optional(),
  email: z.email().max(254),
  code: z.string().regex(/^\d{6}$/),
  locale: z.enum(resellerLocales).optional(),
})

export async function POST(request: Request) {
  const client = requireResellerClient()
  if (!client) return unconfiguredResponse()

  let body: z.infer<typeof requestSchema>
  try {
    const parsed = requestSchema.safeParse(await request.json())
    if (!parsed.success) {
      return Response.json({ code: 'invalid_verification' }, { status: 400 })
    }
    body = parsed.data
  } catch {
    return Response.json({ code: 'invalid_verification' }, { status: 400 })
  }

  let resellerId = body.resellerId
  if (!resellerId) {
    const catalogRes = await getCachedCatalog(body.locale ?? 'en-US')
    if (catalogRes.state !== 'ok') {
      return Response.json({ code: `reseller_${catalogRes.reason}` }, { status: 503 })
    }
    resellerId = catalogRes.catalog.store.id
  }

  try {
    const { grant } = await client.verifyBuyerOtp(
      {
        resellerId,
        email: body.email,
        code: body.code,
      },
      extractClientIp(request),
    )
    const session = await client.exchangeBuyerGrant(grant)
    const headers = new Headers()
    headers.set('Set-Cookie', buildSetBuyerCookieHeader(session.buyerToken, session.expiresAt, isHttpsRequest(request)))

    return Response.json(
      { authenticated: true, email: session.email, expiresAt: session.expiresAt },
      { status: 200, headers },
    )
  } catch (err) {
    return jsonUpstreamError(err, 'verification_failed')
  }
}
