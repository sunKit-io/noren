import { resellerConfiguredCartEditInputSchema } from '@misebako/sdk/schemas'
import { z } from 'zod'
import { jsonUpstreamError, requireResellerClient, unconfiguredResponse } from '@/server/route-helpers'
import { readQuoteSessionFromRequest } from '@/server/session-cookies'

export async function GET(request: Request) {
  const quoteSession = readQuoteSessionFromRequest(request)
  if (!quoteSession) {
    return Response.json({ items: [] })
  }
  const client = requireResellerClient()
  if (!client) return unconfiguredResponse()

  try {
    const result = await client.listConfiguredCart(quoteSession)
    return Response.json(result)
  } catch (err) {
    return jsonUpstreamError(err)
  }
}

export async function POST(request: Request) {
  const client = requireResellerClient()
  if (!client) return unconfiguredResponse()

  const quoteSession = readQuoteSessionFromRequest(request)
  if (!quoteSession) {
    return Response.json({ code: 'quote_expired' }, { status: 400 })
  }

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return Response.json({ code: 'invalid_request' }, { status: 400 })
  }

  const parsed = resellerConfiguredCartEditInputSchema.safeParse(body)
  if (!parsed.success) {
    return Response.json({ code: 'invalid_request' }, { status: 400 })
  }

  try {
    const result = await client.editConfiguredCart(parsed.data, quoteSession, { skipInputValidation: true })
    return Response.json(result)
  } catch (err) {
    return jsonUpstreamError(err)
  }
}

export const PUT = POST

export async function DELETE(request: Request) {
  const client = requireResellerClient()
  if (!client) return unconfiguredResponse()

  const quoteSession = readQuoteSessionFromRequest(request)
  if (!quoteSession) {
    return Response.json({ items: [] })
  }

  let priceRequestId = new URL(request.url).searchParams.get('priceRequestId')
  if (!priceRequestId) {
    try {
      const parsed = z.strictObject({ priceRequestId: z.string().min(1).max(128) }).safeParse(await request.json())
      if (parsed.success) priceRequestId = parsed.data.priceRequestId
    } catch {
      priceRequestId = null
    }
  }
  if (!priceRequestId) {
    return Response.json({ code: 'invalid_request' }, { status: 400 })
  }

  try {
    const result = await client.editConfiguredCart({ priceRequestId, save: false }, quoteSession)
    return Response.json(result)
  } catch (err) {
    return jsonUpstreamError(err)
  }
}
