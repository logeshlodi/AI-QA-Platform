import { createHmac } from 'node:crypto';
import { seededFaker } from './random';

/**
 * Masking: turning a copy of real records into test data that keeps their shape and links but none
 * of the personal values. Each value is replaced by a fake one chosen from a keyed hash of the
 * original, so:
 *   - the same original always masks to the same fake, in every table and every run with the same
 *     key, so joins (a customer's email in orders and in support tickets) still line up;
 *   - without the key, a masked value cannot be traced back to the original;
 *   - the fake has the original's format (an email is an email, a card keeps its length, last four
 *     digits and a valid check digit), so validation and display code still work on it.
 * The key comes from the environment of whoever runs the masking; it is never stored with the data.
 */

export type MaskKind = 'email' | 'name' | 'phone' | 'card' | 'text';

/** The fields of a record to mask, by kind. Fields not listed are copied unchanged. */
export type MaskRules<T> = Partial<Record<keyof T, MaskKind>>;

/** A 31-bit number from the keyed hash of the value, used as a faker seed. */
function seedFor(key: string, kind: MaskKind, value: string): number {
  const digest = createHmac('sha256', key).update(`${kind}\u0000${value.trim().toLowerCase()}`).digest();
  return digest.readUInt32BE(0) & 0x7fffffff;
}

/** The Luhn check digit for a string of digits. */
export function luhnCheckDigit(digits: string): number {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 0) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return (10 - (sum % 10)) % 10;
}

export const isLuhnValid = (digits: string) =>
  /^\d{2,}$/.test(digits) && luhnCheckDigit(digits.slice(0, -1)) === Number(digits.at(-1));

/** One value, masked. Empty values stay empty, so "no phone given" stays visible. */
export function maskValue(kind: MaskKind, value: string, key: string): string {
  if (value === '') return value;
  const faker = seededFaker(seedFor(key, kind, value));
  switch (kind) {
    case 'email':
      // A reserved domain, so a masked address can never reach a real inbox.
      return `${faker.string.alphanumeric({ length: 10, casing: 'lower' })}@example.com`;
    case 'name':
      return faker.person.fullName();
    case 'phone':
      // Same length and the same separators, other digits.
      return value.replace(/\d/g, () => String(faker.number.int({ min: 0, max: 9 })));
    case 'card': {
      const digits = value.replace(/\D/g, '');
      if (digits.length < 5) return value.replace(/\d/g, '0');
      // Keep the last four (people use them to tell cards apart) and replace the rest. The digit just
      // before the last four is chosen so the whole number passes the Luhn check: changing one digit
      // through 0 to 9 reaches every remainder, so exactly one choice works.
      const body = Array.from({ length: digits.length - 5 }, () => faker.number.int({ min: 0, max: 9 })).join(
        '',
      );
      const lastFour = digits.slice(-4);
      const masked = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]
        .map((x) => `${body}${x}${lastFour}`)
        .find((candidate) => isLuhnValid(candidate))!;
      // Put the original's spaces or dashes back where they were.
      let i = 0;
      return value.replace(/\d/g, () => masked[i++]!);
    }
    case 'text':
      return faker.lorem.words(Math.max(1, value.split(/\s+/).length));
  }
}

/** A copy of each record with the listed fields masked. */
export function maskRecords<T extends Record<string, unknown>>(
  records: T[],
  rules: MaskRules<T>,
  key: string,
): T[] {
  if (key.length < 16) throw new Error('masking key must be at least 16 characters');
  return records.map((record) => {
    const copy: Record<string, unknown> = { ...record };
    for (const [field, kind] of Object.entries(rules) as [string, MaskKind][]) {
      const value = copy[field];
      if (typeof value === 'string') copy[field] = maskValue(kind, value, key);
    }
    return copy as T;
  });
}
