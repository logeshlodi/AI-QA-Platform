import { isLuhnValid } from '@aiqa/test-data-engine';

/**
 * Masking of personal data and secrets in what an agent sends to a model (Phase 11, Sprint A0).
 * Each match becomes a numbered placeholder such as `[card-1]`; the same value always gets the same
 * placeholder within one call, so the model can still tell that two fields hold the same card.
 * Numbers are masked only when their own check digits say they are real: a 16-digit order id is
 * left alone, a Luhn-valid card number or a mod-97-valid IBAN is not.
 */
export type PiiKind = 'jwt' | 'bearer' | 'api-key' | 'email' | 'iban' | 'card' | 'phone';

export interface MaskResult {
  text: string;
  /** How many distinct values of each kind were masked. Empty when nothing was. */
  masked: Partial<Record<PiiKind, number>>;
}

interface Detector {
  kind: PiiKind;
  pattern: RegExp;
  /** A further check on the match; the pattern alone would mask too much. */
  accept?: (match: string) => boolean;
}

const digitsOf = (s: string) => s.replace(/\D/g, '');

/** ISO 13616: move the first four characters to the end, letters to numbers, the whole mod 97 is 1. */
export function isIbanValid(value: string): boolean {
  const iban = value.replace(/\s/g, '').toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban)) return false;
  const numeric = (iban.slice(4) + iban.slice(0, 4)).replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
  let rest = 0;
  for (const ch of numeric) rest = (rest * 10 + Number(ch)) % 97;
  return rest === 1;
}

// Order matters: tokens first (they contain dots and digits the later patterns would split), then
// emails, IBANs, cards, and phone numbers last.
const DETECTORS: Detector[] = [
  { kind: 'jwt', pattern: /\beyJ[\w-]{5,}\.eyJ[\w-]{5,}\.[\w-]{10,}/g },
  { kind: 'bearer', pattern: /\bBearer\s+[\w.~+/-]{16,}=*/g },
  {
    kind: 'api-key',
    pattern:
      /\b(?:AKIA[0-9A-Z]{16}|gh[pousr]_[A-Za-z0-9]{30,}|github_pat_\w{40,}|sk-(?:proj-)?[A-Za-z0-9_-]{20,}|xox[abpr]-[A-Za-z0-9-]{10,})\b/g,
  },
  { kind: 'email', pattern: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g },
  {
    kind: 'iban',
    pattern: /\b[A-Z]{2}\d{2}(?:[ ]?[A-Z0-9]{4}){2,7}(?:[ ]?[A-Z0-9]{1,4})?\b/g,
    accept: isIbanValid,
  },
  {
    kind: 'card',
    pattern: /\b\d(?:[ -]?\d){12,18}\b/g,
    accept: (m) => {
      const d = digitsOf(m);
      return d.length >= 13 && d.length <= 19 && isLuhnValid(d);
    },
  },
  {
    kind: 'phone',
    // Three shapes only, so grouped digits in ids, amounts and account numbers stay: an international
    // number with a + and a country code, (555) 123-4567, and 555-123-4567 or 555.123.4567.
    pattern:
      /(?<![\w+])\+\d{1,3}(?:[ .-]?\d{2,5}){2,5}\b|\(\d{3}\)[ ]?\d{3}-\d{4}\b|\b\d{3}([-.])\d{3}\1\d{4}\b/g,
    accept: (m) => {
      const d = digitsOf(m);
      return d.length >= 10 && d.length <= 15;
    },
  },
];

/** The text with every detected value replaced by its placeholder. */
export function maskPii(text: string): MaskResult {
  const masked: Partial<Record<PiiKind, number>> = {};
  let out = text;
  for (const { kind, pattern, accept } of DETECTORS) {
    const seen = new Map<string, string>();
    out = out.replace(pattern, (match) => {
      if (accept && !accept(match)) return match;
      const key = kind === 'email' ? match.toLowerCase() : digitsOf(match) || match;
      let placeholder = seen.get(key);
      if (!placeholder) {
        placeholder = `[${kind}-${seen.size + 1}]`;
        seen.set(key, placeholder);
      }
      return placeholder;
    });
    if (seen.size > 0) masked[kind] = seen.size;
  }
  return { text: out, masked };
}

/** Adds one result's counts to a running total. */
export function addMasked(
  total: Partial<Record<PiiKind, number>>,
  more: Partial<Record<PiiKind, number>>,
): Partial<Record<PiiKind, number>> {
  const next = { ...total };
  for (const [kind, n] of Object.entries(more) as [PiiKind, number][]) next[kind] = (next[kind] ?? 0) + n;
  return next;
}
