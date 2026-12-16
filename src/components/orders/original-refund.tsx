'use client'

import { useEffect, useState } from 'react'
import { z } from 'zod'
import { Button, Group, Text } from '@mantine/core'
import { resellerOriginalRefundResponseSchema, type ResellerLocale, type ResellerOriginalRefundResponse } from '@misebako/sdk/schemas'
import { startAutoRefresh, type AutoRefreshController } from '@misebako/ui/auto-refresh'
import { OriginalRefundCard } from '@misebako/ui/original-refund'
import { localizedNorenError, norenMessages } from '@/i18n'

type RefundDetails = NonNullable<ResellerOriginalRefundResponse['details']>

export function OriginalRefund({ id, locale, status, refresh }: { id: string; locale: ResellerLocale; status: string; refresh: () => Promise<void> }) {
  const [details, setDetails] = useState<RefundDetails | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [readFailed, setReadFailed] = useState(false)
  const [retry, setRetry] = useState(0)
  const url = `/api/orders/${encodeURIComponent(id)}/original-refund`
  const text = norenMessages[locale].originalRefund

  useEffect(() => {
    if (busy) return
    const controller = new AbortController()
    const { signal } = controller
    let watcher: AutoRefreshController | undefined
    let loading = false
    async function read() {
      if (loading || document.hidden || navigator.onLine === false || signal.aborted) return
      loading = true
      try {
        const res = await fetch(url, { signal, cache: 'no-store' })
        if (!res.ok && ![401, 403, 404].includes(res.status)) throw new Error()
        const next = res.ok ? resellerOriginalRefundResponseSchema.parse(await res.json()).details : null
        if (signal.aborted) return
        setReadFailed(false)
        setDetails(next)
        if (next && ['PENDING', 'APPROVED', 'PROCESSING'].includes(next.state)) {
          watcher ??= startAutoRefresh({ poll: read, schedule: 15_000 })
        } else {
          watcher?.stop()
          watcher = undefined
        }
      } catch {
        if (!signal.aborted) setReadFailed(true)
      } finally {
        loading = false
      }
    }
    // Pending refunds own a refresh controller. Other states only recheck on resume or explicit changes.
    const resume = () => { if (!watcher) void read() }
    void read()
    document.addEventListener('visibilitychange', resume)
    window.addEventListener('online', resume)
    return () => {
      controller.abort()
      watcher?.stop()
      document.removeEventListener('visibilitychange', resume)
      window.removeEventListener('online', resume)
    }
  }, [url, status, busy, retry])

  if (readFailed) {
    return (
      <Group gap="xs" role="status">
        <Text size="sm">{text.unavailable}</Text>
        <Button size="compact-sm" variant="default" onClick={() => setRetry(value => value + 1)}>
          {norenMessages[locale].orders.retryLoad}
        </Button>
      </Group>
    )
  }
  if (!details) return null

  async function submit(body: { action: 'request'; amountMinor: string; previousCase?: string } | { action: 'withdraw'; caseId: string }) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
      const result = await res.json()
      if (!res.ok) throw new Error(z.object({ code: z.string() }).parse(result).code)
      setDetails(resellerOriginalRefundResponseSchema.parse(result).details)
      await refresh()
    } catch (cause) {
      setError(localizedNorenError(locale, cause instanceof Error ? cause.message : '', norenMessages[locale].orders.actionError))
    } finally {
      setBusy(false)
    }
  }

  return (
    <OriginalRefundCard
      details={details}
      locale={locale}
      busy={busy}
      error={error || undefined}
      onClearError={() => setError('')}
      onRequest={({ amountMinor, previousCase }) => submit({ action: 'request', amountMinor, previousCase })}
      onWithdraw={caseId => submit({ action: 'withdraw', caseId })}
    />
  )
}
