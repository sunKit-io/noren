import { cookies } from 'next/headers'
import {
  buyerSessionCookieCodec,
  quoteSessionCookieCodec,
  referralCookieCodec,
} from './cookie-codec.ts'

export function readBuyerTokenFromCookieHeader(cookieHeader: string | null): string | null {
  return buyerSessionCookieCodec.readFromHeader(cookieHeader)
}

export async function readBuyerToken(): Promise<string | null> {
  return buyerSessionCookieCodec.readFromStore(await cookies())
}

export function buildSetBuyerCookieHeader(token: string, expiresAtIso: string, isHttps: boolean): string {
  return buyerSessionCookieCodec.buildSetHeader(token, expiresAtIso, isHttps)
}

export function buildClearBuyerCookieHeaders(isHttps: boolean): string[] {
  return buyerSessionCookieCodec.formatClearHeaders(isHttps)
}

export function readQuoteSessionFromRequest(request: Request): string | null {
  return quoteSessionCookieCodec.readFromRequest(request)
}

export function getOrCreateQuoteSession(request: Request): { token: string; setCookieHeader?: string } {
  return quoteSessionCookieCodec.getOrCreate(request)
}

export function readReferralCodeFromRequest(request: Request): string | null {
  return referralCookieCodec.readFromRequest(request)
}

export async function readReferralCode(): Promise<string | null> {
  return referralCookieCodec.readFromStore(await cookies())
}

export function buildSetReferralCookieHeader(code: string, isHttps: boolean): string {
  return referralCookieCodec.buildSetHeader(code, isHttps)
}
