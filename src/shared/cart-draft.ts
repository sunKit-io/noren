// Cart form input the buyer typed but has not yet ordered with. Kept in
// sessionStorage (this tab only, cleared when it closes) so it survives a
// round trip to the hosted checkout page and back. The email must never go
// to localStorage.
const EMAIL_KEY = 'noren.cart-email'
type DraftStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

function storageOrNull(storage?: DraftStorage): DraftStorage | null {
  if (storage) return storage
  if (typeof window === 'undefined') return null
  return window.sessionStorage
}

export function readCartDraftEmail(storage?: DraftStorage): string {
  try {
    return storageOrNull(storage)?.getItem(EMAIL_KEY)?.slice(0, 254) ?? ''
  } catch {
    return ''
  }
}

export function saveCartDraftEmail(email: string, storage?: DraftStorage): void {
  try {
    const store = storageOrNull(storage)
    if (!store) return
    const value = email.slice(0, 254)
    if (value.trim()) store.setItem(EMAIL_KEY, value)
    else store.removeItem(EMAIL_KEY)
  } catch {
    // Ignore storage errors
  }
}

export function clearCartDraftEmail(storage?: DraftStorage): void {
  try {
    storageOrNull(storage)?.removeItem(EMAIL_KEY)
  } catch {
    // Ignore storage errors
  }
}
