import { resellerLocales } from '@misebako/sdk/schemas'
import { z } from 'zod'
import { getCachedCatalog } from '@/server/edge-cache'
import { extractClientIp, jsonUpstreamError, requireResellerClient, unconfiguredResponse } from '@/server/route-helpers'

const requestSchema = z.strictObject({
  resellerId: z.uuid().optional(),
  email: z.email().max(254),
  botCheckToken: z.string().max(4096).optional(),
  locale: z.enum(resellerLocales).optional(),
  nextPath: z.string().min(1).max(256).optional(),
})

export async function POST(request: Request) {
  const client = requireResellerClient()
  if (!client) return unconfiguredResponse()

  let body: z.infer<typeof requestSchema>
  try {
    const parsed = requestSchema.safeParse(await request.json())
    if (!parsed.success) {
      return Response.json({ code: 'invalid_request' }, { status: 400 })
    }
    body = parsed.data
  } catch {
    return Response.json({ code: 'invalid_request' }, { status: 400 })
  }

  const locale = body.locale ?? 'en-US'
  let resellerId = body.resellerId
  if (!resellerId) {
    const catalogRes = await getCachedCatalog(locale)
    if (catalogRes.state !== 'ok') {
      return Response.json({ code: `reseller_${catalogRes.reason}` }, { status: 503 })
    }
    resellerId = catalogRes.catalog.store.id
  }

  try {
    const payload = await client.sendBuyerOtp(
      {
        resellerId,
        email: body.email,
        botCheckToken: body.botCheckToken,
        locale,
        ...(body.nextPath ? { nextPath: body.nextPath } : {}),
      },
      extractClientIp(request),
    )
    if (payload.method === 'main_auth') {
      return Response.json({ sent: false, ...payload })
    }
    return Response.json({ sent: true, ...payload })
  } catch (err) {
    return jsonUpstreamError(err)
  }
}
