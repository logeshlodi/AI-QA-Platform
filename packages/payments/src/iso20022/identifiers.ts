/**
 * Identifiers that ISO 20022 messages carry and the XSD only checks by shape: an IBAN (ISO 13616,
 * whose check digits the schema cannot verify) and a BIC (ISO 9362).
 */

/** True when the IBAN's two check digits are right (mod 97 = 1). Spaces are ignored. */
export function ibanValid(iban: string): boolean {
  const compact = iban.replace(/\s+/g, '').toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(compact)) return false;
  const rearranged = compact.slice(4) + compact.slice(0, 4);
  // Letters become two digits (A = 10 ... Z = 35); the remainder is taken piece by piece, as the
  // number is far too long for a JavaScript number.
  let remainder = 0;
  for (const char of rearranged) {
    const value = /\d/.test(char) ? char : String(char.charCodeAt(0) - 55);
    for (const digit of value) remainder = (remainder * 10 + Number(digit)) % 97;
  }
  return remainder === 1;
}

/** The IBAN with its two check digits worked out; for building test accounts. */
export function withIbanCheckDigits(country: string, bban: string): string {
  for (let check = 2; check <= 98; check++) {
    const candidate = `${country}${String(check).padStart(2, '0')}${bban}`;
    if (ibanValid(candidate)) return candidate;
  }
  throw new Error(`no check digits make ${country}??${bban} valid`);
}

/** A BIC: 4 letters or digits for the institution, 2 letters for the country, 2 for the location, optional 3 for a branch. */
export function bicValid(bic: string): boolean {
  return /^[A-Z0-9]{4}[A-Z]{2}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(bic);
}
