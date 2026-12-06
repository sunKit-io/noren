'use client'

import { useEffect, useMemo, useState } from 'react'
import type { ResellerCheckoutLineInput, ResellerPromoPreviewResponse } from '@misebako/sdk/schemas'

export const PROMO_CODE_FORMAT = /^[A-Za-z0-9_-]{1,48}$/

type PreviewReply = {
  key: string
  value?: ResellerPromoPreviewResponse
  errorCode?: string
}

export function usePromoPreview({
  items,
  promoCode,
  email,
  enabled,
}: {
  items: ResellerCheckoutLineInput[]
  promoCode: string
  email?: string
  enabled: boolean
}): { loading: boolean; value?: ResellerPromoPreviewResponse; errorCode?: string } {
  const trimmedCode = promoCode.trim().toUpperCase()
  const trimmedEmail = email?.trim() ?? ''
  const malformed = Boolean(trimmedCode && !PROMO_CODE_FORMAT.test(trimmedCode))

  const body = useMemo(
    () =>
      JSON.stringify({
        items,
        promoCode: trimmedCode,
        ...(trimmedEmail ? { email: trimmedEmail } : {}),
      }),
    [items, trimmedCode, trimmedEmail],
  )

  const key = enabled && trimmedCode && items.length > 0 && !malformed ? body : ''
  const [reply, setReply] = useState<PreviewReply | null>(null)

  useEffect(() => {
    if (!key) return
    let current = true
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      try {
        const res = await fetch('/api/promo/preview', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: key,
          signal: controller.signal,
        })
        const payload = (await res.json().catch(() => ({}))) as Partial<ResellerPromoPreviewResponse> & { code?: string }
        if (!current) return
        if (!res.ok || !payload.promoCode || !payload.totalMinor) {
          setReply({ key, errorCode: payload.code ?? 'promo_unavailable' })
          return
        }
        setReply({ key, value: payload as ResellerPromoPreviewResponse })
      } catch (err) {
        if (!current || (err instanceof DOMException && err.name === 'AbortError')) return
        setReply({ key, errorCode: 'upstream_unreachable' })
      }
    }, 300)

    return () => {
      current = false
      clearTimeout(timer)
      controller.abort()
    }
  }, [key])

  if (!enabled || !trimmedCode || items.length === 0) return { loading: false }
  if (malformed) return { loading: false, errorCode: 'promo_unavailable' }
  return reply?.key === key
    ? { loading: false, value: reply.value, errorCode: reply.errorCode }
    : { loading: true }
}
