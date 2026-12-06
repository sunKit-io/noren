'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { useCart } from '@/components/checkout/cart-provider'
import { useBuyer } from '@/components/orders/buyer-provider'
import { applyNorenStaySignedInPreference } from '@/components/orders/stay-signed-in-prompt'
import { consumeCartCheckout } from '@/shared/cart-checkout'
import { clearCartDraftEmail } from '@/shared/cart-draft'
import { clearSavedPromo } from '@/shared/promo-storage'

export function useGrantExchange({
  initialGrant,
  cartCheckoutId = null,
  errorFallback,
  replacePath,
}: {
  initialGrant: string | null
  cartCheckoutId?: string | null
  errorFallback: string
  replacePath: string
}) {
  const router = useRouter()
  const { subtractPurchased, refreshConfigured } = useCart()
  const { refresh: refreshBuyer, broadcastAuth, openStaySignedInPrompt } = useBuyer()
  const exchangedRef = useRef<string | null>(null)
  const mountedRef = useRef(true)
  const latestRef = useRef({ errorFallback, replacePath, subtractPurchased, refreshConfigured, refreshBuyer, broadcastAuth, openStaySignedInPrompt, router })
  latestRef.current = { errorFallback, replacePath, subtractPurchased, refreshConfigured, refreshBuyer, broadcastAuth, openStaySignedInPrompt, router }
  const [exchanging, setExchanging] = useState(Boolean(initialGrant))
  const [exchangeError, setExchangeError] = useState<string | null>(null)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  useEffect(() => {
    function settleCart() {
      const purchased = consumeCartCheckout(cartCheckoutId)
      if (purchased === null) return false
      latestRef.current.subtractPurchased(purchased)
      // The order went through: the promo code and email typed in the cart
      // were only kept for a round trip back from checkout.
      clearSavedPromo()
      clearCartDraftEmail()
      return true
    }
    if (!initialGrant) {
      if (settleCart()) void latestRef.current.refreshConfigured()
      setExchanging(false)
      return
    }
    if (exchangedRef.current === initialGrant) return
    exchangedRef.current = initialGrant
    setExchanging(true)

    ;(async () => {
      const {
        errorFallback: fallback,
        replacePath: targetPath,
        refreshConfigured: reloadConfigured,
        refreshBuyer: reloadBuyer,
        broadcastAuth: emitAuth,
        openStaySignedInPrompt: showStayPrompt,
        router: navRouter,
      } = latestRef.current
      try {
        const res = await fetch('/api/auth/exchange', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ grant: initialGrant }),
        })
        if (!res.ok) {
          if (mountedRef.current) {
            setExchangeError(fallback)
            setExchanging(false)
          }
          return
        }
        const hadCheckout = settleCart()
        const shouldPrompt = !hadCheckout && !cartCheckoutId
          ? (await applyNorenStaySignedInPreference()) === 'prompt'
          : false
        await Promise.all([reloadConfigured(), reloadBuyer()])
        emitAuth('signin')

        if (!mountedRef.current) return
        if (targetPath !== window.location.pathname) {
          setExchanging(false)
          navRouter.replace(targetPath)
        } else {
          window.history.replaceState(null, '', targetPath)
          setExchanging(false)
          navRouter.refresh()
        }
        if (shouldPrompt) showStayPrompt()
      } catch {
        if (mountedRef.current) {
          setExchangeError(fallback)
          setExchanging(false)
        }
      }
    })()
  }, [initialGrant, cartCheckoutId])

  return { exchanging, exchangeError }
}
