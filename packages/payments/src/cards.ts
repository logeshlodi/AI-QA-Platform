/**
 * Card number helpers: the Luhn check digit (ISO/IEC 7812) and PCI DSS-style masking, which keeps at
 * most the first six and last four digits. (Masking card numbers inside log lines is the order
 * service's log-redaction.ts; this is for the PAN field itself.)
 */

/** True when the digits pass the Luhn (mod 10) check. */
export function luhnValid(pan: string): boolean {
  if (!/^\d{2,19}$/.test(pan)) return false;
  let sum = 0;
  for (let i = 0; i < pan.length; i++) {
    let digit = Number(pan[pan.length - 1 - i]);
    if (i % 2 === 1) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
  }
  return sum % 10 === 0;
}

/** The check digit that makes `partial` + digit pass Luhn; for building test card numbers. */
export function luhnCheckDigit(partial: string): string {
  for (let d = 0; d <= 9; d++) if (luhnValid(`${partial}${d}`)) return String(d);
  throw new Error(`"${partial}" is not a string of digits`);
}

/** First six and last four kept, the rest replaced: 4111111111111111 becomes 411111******1111. */
export function maskPan(pan: string): string {
  if (pan.length < 13) return '*'.repeat(pan.length);
  return `${pan.slice(0, 6)}${'*'.repeat(pan.length - 10)}${pan.slice(-4)}`;
}
