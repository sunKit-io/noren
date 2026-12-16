import type { ResellerPriceRequestStatusResponse, ResellerQuotedSnapshot } from '@misebako/sdk/schemas'

export type QuoteState =
  | { phase: 'form' | 'declined'; code?: string | null }
  | { phase: 'polling' | 'expired' }
  | { phase: 'quoted'; quote: ResellerQuotedSnapshot }

/** The field a declined quote asks the buyer to correct, when the form has it. */
export function fieldForDecline(code: string | null, fields: readonly { key: string; type?: string }[]): string | undefined {
  const sessionError = code === 'quote_session_expired' || code === 'quote_session_invalid'
  return fields.find(field => sessionError ? field.key === 'session' && field.type === 'credential'
    : code === `quote_${field.key}_invalid`)?.key
}

export function quoteStateForStatus(
  status: ResellerPriceRequestStatusResponse,
  fields: readonly { key: string; type?: string }[],
): QuoteState {
  switch (status.status) {
    case 'pending': return { phase: 'polling' }
    case 'expired': return { phase: 'expired' }
    case 'quoted': return { phase: 'quoted', quote: status.quote }
    case 'declined': {
      const { code } = status
      if (code === 'quote_expired') return { phase: 'expired' }
      const correctable = code === 'invalid_quote_inputs' || fieldForDecline(code ?? null, fields) !== undefined
      return { phase: correctable ? 'form' : 'declined', code }
    }
  }
}
