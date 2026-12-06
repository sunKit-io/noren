'use client'

import Link from 'next/link'
import { Button } from '@mantine/core'
import { StatusPage } from '@misebako/ui/status-page'
import { useDisplayPrices } from '@/components/layout/display-currency'
import { norenMessages } from '@/i18n'

export default function NotFound() {
  const { locale } = useDisplayPrices()
  const messages = norenMessages[locale]

  return (
    <StatusPage
      title={messages.notFound.title}
      description={messages.notFound.description}
      actions={
        <Button component={Link} href="/products">
          {messages.cart.browse}
        </Button>
      }
    />
  )
}
