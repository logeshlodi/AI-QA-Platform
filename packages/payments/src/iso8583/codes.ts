/**
 * ISO 8583:1987 response codes (field 39) that authorisations commonly return, with what each means
 * for the merchant: approved, declined (the cardholder must pay another way) or retry (a technical
 * problem; the same authorisation may succeed later).
 */
export type Outcome = 'approved' | 'declined' | 'retry';

export const RESPONSE_CODES: Readonly<Record<string, { meaning: string; outcome: Outcome }>> = {
  '00': { meaning: 'Approved', outcome: 'approved' },
  '01': { meaning: 'Refer to card issuer', outcome: 'declined' },
  '05': { meaning: 'Do not honour', outcome: 'declined' },
  '12': { meaning: 'Invalid transaction', outcome: 'declined' },
  '13': { meaning: 'Invalid amount', outcome: 'declined' },
  '14': { meaning: 'Invalid card number', outcome: 'declined' },
  '30': { meaning: 'Format error', outcome: 'declined' },
  '41': { meaning: 'Lost card, pick up', outcome: 'declined' },
  '43': { meaning: 'Stolen card, pick up', outcome: 'declined' },
  '51': { meaning: 'Insufficient funds', outcome: 'declined' },
  '54': { meaning: 'Expired card', outcome: 'declined' },
  '55': { meaning: 'Incorrect PIN', outcome: 'declined' },
  '61': { meaning: 'Exceeds withdrawal amount limit', outcome: 'declined' },
  '91': { meaning: 'Issuer or switch inoperative', outcome: 'retry' },
  '96': { meaning: 'System malfunction', outcome: 'retry' },
};

/** What a response code means; an unknown code is a decline, never an approval. */
export function describeResponse(code: string): { code: string; meaning: string; outcome: Outcome } {
  const known = RESPONSE_CODES[code];
  return known ? { code, ...known } : { code, meaning: `Unknown response code ${code}`, outcome: 'declined' };
}
