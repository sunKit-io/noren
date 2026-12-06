const PROMO_STORAGE_KEY = 'noren.promo'
const PROMO_FORMAT = /^[A-Za-z0-9_-]{1,48}$/

export function readSavedPromo(): string {
  if (typeof window === 'undefined') return ''
  try {
    const raw = window.sessionStorage.getItem(PROMO_STORAGE_KEY)
    if (!raw) return ''
    const normalized = raw.trim().toUpperCase()
    return PROMO_FORMAT.test(normalized) ? normalized : ''
  } catch {
    return ''
  }
}

export function savePromo(code: string): void {
  if (typeof window === 'undefined') return
  const normalized = code.trim().toUpperCase()
  if (!PROMO_FORMAT.test(normalized)) return
  try {
    window.sessionStorage.setItem(PROMO_STORAGE_KEY, normalized)
  } catch {
    // Ignore storage errors
  }
}

export function clearSavedPromo(): void {
  if (typeof window === 'undefined') return
  try {
    window.sessionStorage.removeItem(PROMO_STORAGE_KEY)
  } catch {
    // Ignore storage errors
  }
}
