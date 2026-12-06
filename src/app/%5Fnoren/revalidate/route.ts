import { verifyResellerRevalidate } from '@misebako/sdk/hmac'
import { resellerRevalidateBodySchema } from '@misebako/sdk/schemas'
import { getCachedCatalog, getWebhookSecret, purgeCatalogCache } from '@/server/edge-cache'

export async function POST(request: Request) {
  const tsHeader = request.headers.get('x-misebako-timestamp')
  const signature = request.headers.get('x-misebako-signature')
  if (!tsHeader || !signature) {
    return Response.json({ error: 'missing_signature' }, { status: 401 })
  }

  const timestamp = Number(tsHeader)
  if (!Number.isSafeInteger(timestamp)) {
    return Response.json({ error: 'invalid_timestamp' }, { status: 401 })
  }

  const rawBody = await request.text()

  let secret = await getWebhookSecret()
  if (!secret) {
    await getCachedCatalog('en-US')
    secret = await getWebhookSecret()
  }
  if (!secret) {
    return Response.json({ error: 'webhook_secret_unavailable' }, { status: 401 })
  }

  const valid = await verifyResellerRevalidate(secret, timestamp, rawBody, signature)
  if (!valid) {
    return Response.json({ error: 'invalid_signature' }, { status: 401 })
  }

  let json: unknown
  try {
    json = JSON.parse(rawBody)
  } catch {
    return Response.json({ error: 'invalid_json' }, { status: 400 })
  }

  const parsed = resellerRevalidateBodySchema.safeParse(json)
  if (!parsed.success) {
    return Response.json({ error: 'invalid_payload' }, { status: 400 })
  }

  await purgeCatalogCache()
  return Response.json({ ok: true, resellerId: parsed.data.resellerId, revision: parsed.data.revision })
}
