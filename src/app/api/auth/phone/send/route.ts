import { resellerLocales, resellerPhoneSendInputSchema } from '@misebako/sdk/schemas'
import { z } from 'zod'
import { extractClientIp, jsonUpstreamError, requireResellerClient, unconfiguredResponse } from '@/server/route-helpers'
import { readBuyerTokenFromCookieHeader } from '@/server/session-cookies'

const requestSchema = resellerPhoneSendInputSchema.extend({
  locale: z.enum(resellerLocales).optional(),
})

export async function POST(request: Request) {
  const buyerToken = readBuyerTokenFromCookieHeader(request.headers.get('cookie'))
  if (!buyerToken) {
    return Response.json({ code: 'session_expired' }, { status: 401 })
  }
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

  const { locale, ...phonePayload } = body
  try {
    const result = await client.sendBuyerPhoneCode(buyerToken, phonePayload, {
      clientIp: extractClientIp(request),
      locale: locale ?? 'en-US',
    })
    return Response.json(result)
  } catch (err) {
    return jsonUpstreamError(err)
  }
}
