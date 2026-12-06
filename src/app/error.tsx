'use client'

import Link from 'next/link'
import { Button } from '@mantine/core'
import { StatusPage } from '@misebako/ui/status-page'
import { useDisplayPrices } from '@/components/layout/display-currency'
import { norenMessages } from '@/i18n'

export default function ErrorPage({ reset }: { reset: () => void }) {
  const { locale } = useDisplayPrices()
  const messages = norenMessages[locale]
  const t = messages.unavailable

  return (
    <StatusPage
      kind="error"
      title={t.errorTitle}
      description={t.errorBody}
      actions={
        <>
          <Button onClick={reset}>{t.retry}</Button>
          <Button component={Link} href="/" variant="default">
            {messages.nav.home}
          </Button>
        </>
      }
    />
  )
}
