import assert from 'node:assert/strict'
import { test } from 'node:test'
import { clearCartDraftEmail, readCartDraftEmail, saveCartDraftEmail } from '../src/shared/cart-draft.ts'

function memoryStorage() {
  const map = new Map<string, string>()
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
    removeItem: (key: string) => void map.delete(key),
    size: () => map.size,
  }
}

test('cart draft email survives a round trip and clears', () => {
  const storage = memoryStorage()
  assert.equal(readCartDraftEmail(storage), '')
  saveCartDraftEmail('buyer@example.com', storage)
  assert.equal(readCartDraftEmail(storage), 'buyer@example.com')
  saveCartDraftEmail('   ', storage)
  assert.equal(readCartDraftEmail(storage), '')
  assert.equal(storage.size(), 0)
  saveCartDraftEmail('buyer@example.com', storage)
  clearCartDraftEmail(storage)
  assert.equal(readCartDraftEmail(storage), '')
})

test('cart draft email tolerates storage errors', () => {
  const broken = {
    getItem: () => { throw new Error('denied') },
    setItem: () => { throw new Error('denied') },
    removeItem: () => { throw new Error('denied') },
  }
  assert.equal(readCartDraftEmail(broken), '')
  saveCartDraftEmail('buyer@example.com', broken)
  clearCartDraftEmail(broken)
})
