/**
 * What the service writes to its log never holds personal data or secrets. Log lines are kept, copied
 * into other tools and read by more people than the database is, so values that could identify a
 * person or open an account are replaced before the line is written: email addresses, card numbers,
 * bearer tokens and JWTs, a user name or password inside a URL, and an API key in a query string. Error messages are the usual way
 * such values reach a log, because a driver or a parser repeats the value it refused.
 */

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
// 13 to 19 digits, optionally in groups split by spaces or dashes, as card numbers are written.
const CARD_CANDIDATE = /\b\d(?:[ -]?\d){12,18}\b/g;
const BEARER = /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi;
const JWT = /\beyJ[A-Za-z0-9_-]*\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*/g;
const URL_CREDENTIALS = /\b([a-z][a-z0-9+.-]*:\/\/)[^/\s:@]+(?::[^/\s@]*)?@/gi;
// A partner's API key sent as ?api_key=... (partner.ts): a URL in an error message would carry it.
const API_KEY_PARAM = /([?&]api_key=)[^&\s#"']+/gi;

/** True when the digits pass the Luhn check that every card number passes. */
function luhn(digits: string): boolean {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return sum % 10 === 0;
}

/** The text with personal data and secrets replaced by a label in brackets. */
export function scrub(text: string): string {
  return (
    text
      .replace(URL_CREDENTIALS, '$1[credentials]@')
      .replace(API_KEY_PARAM, '$1[key]')
      .replace(BEARER, '$1 [token]')
      .replace(JWT, '[token]')
      .replace(EMAIL, '[email]')
      // Only numbers that pass the Luhn check: an order total or a timestamp of the same length stays.
      .replace(CARD_CANDIDATE, (match) => {
        const digits = match.replace(/\D/g, '');
        return luhn(digits) ? `[card ending ${digits.slice(-4)}]` : match;
      })
  );
}

/** A copy of a log line's fields with every string scrubbed, however deep it sits. */
export function scrubFields(value: unknown): unknown {
  if (typeof value === 'string') return scrub(value);
  if (Array.isArray(value)) return value.map(scrubFields);
  if (value && typeof value === 'object')
    return Object.fromEntries(Object.entries(value).map(([key, v]) => [key, scrubFields(v)]));
  return value;
}
