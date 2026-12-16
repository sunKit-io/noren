import assert from 'node:assert/strict'
import test from 'node:test'
import { fieldForDecline, quoteStateForStatus } from '../src/shared/quote-state.ts'

const fields = [{ key: 'session', type: 'credential' }, { key: 'account' }]
const decline = (code: string) => quoteStateForStatus({ status: 'declined', code }, fields)

test('returns correctable quote declines to the buyer and keeps other declines terminal', () => {
  assert.equal(decline('quote_session_expired').phase, 'form')
  assert.equal(fieldForDecline('quote_session_expired', fields), 'session')
  assert.equal(fieldForDecline('quote_session_expired', [{ key: 'session' }]), undefined)
  assert.equal(decline('quote_account_invalid').phase, 'form')
  assert.equal(decline('invalid_quote_inputs').phase, 'form')
  assert.equal(decline('quote_other_invalid').phase, 'declined')
  assert.equal(decline('quote_expired').phase, 'expired')
})

test('only pending requests continue refreshing and quoted requests carry their snapshot', () => {
  assert.deepEqual(quoteStateForStatus({ status: 'pending' }, fields), { phase: 'polling' })
  assert.deepEqual(quoteStateForStatus({ status: 'expired' }, fields), { phase: 'expired' })
  const quote = {
    id: 'quote', priceRequestId: 'request', skuId: 'item', title: 'Item', quantity: 1, unitMinor: '100',
    total: '100', currency: 'USD', expiresAt: '2026-12-13T00:00:00Z', fulfillmentMode: 'DIRECT',
    accountMask: null, cartLabel: null, eligibilitySummary: null, available: true,
  } as const
  assert.deepEqual(quoteStateForStatus({ status: 'quoted', quote }, fields), { phase: 'quoted', quote })
})
