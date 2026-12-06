import {
  resellerCheckoutCreateInputSchema,
  resellerCheckoutLineInputSchema,
  resellerLocales,
  resellerShortagePolicies,
} from '@misebako/sdk/schemas'
import { z } from 'zod'
import { resolveCheckoutReturnUrl } from '@/server/checkout-return-url'
import { getCachedCatalog } from '@/server/edge-cache'
import { jsonUpstreamError, requireResellerClient, unconfiguredResponse } from '@/server/route-helpers'
import {
  readBuyerTokenFromCookieHeader,
  readQuoteSessionFromRequest,
  readReferralCodeFromRequest,
} from '@/server/session-cookies'
import { normalizeReferralCode } from '@/shared/cookie-names'

const checkoutRequestSchema = z.strictObject({
  items: z.array(resellerCheckoutLineInputSchema).min(1).max(10),
  email: z.email().max(254).optional(),
  policy: z.enum(resellerShortagePolicies).optional(),
  promoCode: z.string().trim().min(1).max(48).optional(),
  referralCode: z.string().trim().min(1).max(64).optional(),
  locale: z.enum(resellerLocales).optional(),
  currency: z.string().regex(/^[A-Z]{3}$/).optional(),
  returnUrl: z.url().optional(),
  cartCheckoutId: z.uuid().optional(),
})

export async function POST(request: Request) {
  const client = requireResellerClient()
  if (!client) return unconfiguredResponse()

  let body: z.infer<typeof checkoutRequestSchema>
  try {
    const raw = await request.json()
    const parsed = checkoutRequestSchema.safeParse(raw)
    if (!parsed.success) {
      return Response.json({ code: 'invalid_request' }, { status: 400 })
    }
    body = parsed.data
  } catch {
    return Response.json({ code: 'invalid_request' }, { status: 400 })
  }

  const locale = body.locale ?? 'en-US'
  const catalogRes = await getCachedCatalog(locale)
  if (catalogRes.state !== 'ok') {
    const status = catalogRes.reason === 'suspended' ? 403 : 503
    return Response.json({ code: `reseller_${catalogRes.reason}` }, { status })
  }

  const buyerToken = readBuyerTokenFromCookieHeader(request.headers.get('cookie'))
  const quoteSession = readQuoteSessionFromRequest(request) ?? undefined
  const cookieReferral = readReferralCodeFromRequest(request)
  const resolvedReferral = normalizeReferralCode(body.referralCode) ?? cookieReferral
  const idempotencyKey = request.headers.get('idempotency-key') ?? crypto.randomUUID()
  const payload = resellerCheckoutCreateInputSchema.safeParse({
    items: body.items,
    email: body.email,
    buyerToken: buyerToken ?? undefined,
    promoCode: body.promoCode,
    referralCode: catalogRes.catalog.store.affiliateEnabled && resolvedReferral ? resolvedReferral : undefined,
    locale,
    currency: body.currency,
    returnUrl: resolveCheckoutReturnUrl(catalogRes.catalog.store.domain, body.returnUrl, body.cartCheckoutId),
  })
  if (!payload.success) {
    return Response.json({ code: 'invalid_request' }, { status: 400 })
  }

  try {
    const result = await client.createCheckout(payload.data, idempotencyKey, quoteSession, { skipInputValidation: true })
    return Response.json(result)
  } catch (err) {
    return jsonUpstreamError(err, 'checkout_failed')
  }
}
