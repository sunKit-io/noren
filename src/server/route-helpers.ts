import { ResellerClientError } from '@misebako/sdk/client'
import { getResellerClient } from './env'
import { getServerLocale } from './request-context'

export function requireResellerClient() {
  return getResellerClient()
}

export async function localizedResellerClient(request: Request) {
  return getResellerClient(await getServerLocale(new URL(request.url).searchParams.get('locale')))
}

export function unconfiguredResponse() {
  return Response.json({ code: 'reseller_unconfigured' }, { status: 503 })
}

export function unauthorizedSessionResponse() {
  return Response.json({ code: 'session_expired' }, { status: 401 })
}

export function jsonUpstreamError(err: unknown, fallbackCode = 'upstream_unreachable') {
  if (err instanceof ResellerClientError) {
    return Response.json({ code: err.code }, { status: err.status })
  }
  return Response.json({ code: fallbackCode }, { status: 502 })
}

export function extractClientIp(request: Request): string | null {
  return request.headers.get('cf-connecting-ip') ?? request.headers.get('x-forwarded-for')
}
