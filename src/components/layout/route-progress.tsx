'use client'

import { NavigationProgress } from '@misebako/ui/navigation-progress'
import { usePathname, useSearchParams } from 'next/navigation'

export function RouteProgress({ label }: { label: string }) {
  const pathname = usePathname()
  const query = useSearchParams().toString()
  return <NavigationProgress label={label} routeKey={query ? `${pathname}?${query}` : pathname} />
}
