/**
 * The ISO 8583:1987 data elements this module knows, from the public standard: how each one is
 * typed and how long it may be. A card network's own specification narrows these further; this is
 * the common core that authorisations, reversals and network messages use.
 *
 * Types (from the standard):
 *   n   digits only
 *   an  letters and digits
 *   ans letters, digits and special characters (any printable ASCII here)
 *   z   track data (digits, '=' and 'D' as the separator)
 *   b   binary; given to and returned from this module as upper-case hex
 *
 * Length formats:
 *   fixed   always exactly `length` characters (or bytes, for b)
 *   LLVAR   a 2-digit length prefix, then up to `length` characters
 *   LLLVAR  a 3-digit length prefix, then up to `length` characters (or bytes, for b)
 */
export type FieldType = 'n' | 'an' | 'ans' | 'z' | 'b';
export type LengthFormat = 'fixed' | 'LLVAR' | 'LLLVAR';

export interface FieldSpec {
  name: string;
  type: FieldType;
  length: number;
  format: LengthFormat;
}

const f = (name: string, type: FieldType, length: number, format: LengthFormat = 'fixed'): FieldSpec => ({
  name,
  type,
  length,
  format,
});

export const FIELDS: Readonly<Record<number, FieldSpec>> = {
  2: f('Primary account number (PAN)', 'n', 19, 'LLVAR'),
  3: f('Processing code', 'n', 6),
  4: f('Amount, transaction', 'n', 12),
  7: f('Transmission date and time (MMDDhhmmss, UTC)', 'n', 10),
  11: f('System trace audit number (STAN)', 'n', 6),
  12: f('Time, local transaction (hhmmss)', 'n', 6),
  13: f('Date, local transaction (MMDD)', 'n', 4),
  14: f('Date, expiration (YYMM)', 'n', 4),
  18: f('Merchant type (MCC)', 'n', 4),
  22: f('Point of service entry mode', 'n', 3),
  25: f('Point of service condition code', 'n', 2),
  32: f('Acquiring institution identification code', 'n', 11, 'LLVAR'),
  35: f('Track 2 data', 'z', 37, 'LLVAR'),
  37: f('Retrieval reference number', 'an', 12),
  38: f('Authorisation identification response', 'an', 6),
  39: f('Response code', 'an', 2),
  41: f('Card acceptor terminal identification', 'ans', 8),
  42: f('Card acceptor identification code', 'ans', 15),
  43: f('Card acceptor name and location', 'ans', 40),
  49: f('Currency code, transaction (ISO 4217 numeric)', 'n', 3),
  52: f('Personal identification number (PIN) data', 'b', 8),
  55: f('ICC (chip) data', 'b', 255, 'LLLVAR'),
  64: f('Message authentication code (MAC)', 'b', 8),
  70: f('Network management information code', 'n', 3),
  90: f('Original data elements', 'n', 42),
  128: f('Message authentication code (MAC), secondary', 'b', 8),
};

const PATTERNS: Record<Exclude<FieldType, 'b'>, RegExp> = {
  n: /^[0-9]*$/,
  an: /^[A-Za-z0-9]*$/,
  ans: /^[\x20-\x7E]*$/,
  z: /^[0-9=D]*$/,
};

/** Thrown for anything that breaks the standard; `field` is the data element number, when there is one. */
export class Iso8583Error extends Error {
  constructor(
    message: string,
    readonly field?: number,
  ) {
    super(field === undefined ? message : `field ${field} (${FIELDS[field]?.name ?? 'unknown'}): ${message}`);
    this.name = 'Iso8583Error';
  }
}

/** Checks one value against its field's type and length; returns it unchanged when it passes. */
export function checkField(field: number, value: string): string {
  const spec = FIELDS[field];
  if (!spec) throw new Iso8583Error(`this module does not define field ${field}`);
  if (spec.type === 'b') {
    if (!/^([0-9A-F]{2})*$/.test(value)) throw new Iso8583Error('binary values are upper-case hex', field);
    const bytes = value.length / 2;
    if (spec.format === 'fixed' && bytes !== spec.length)
      throw new Iso8583Error(`must be ${spec.length} bytes, got ${bytes}`, field);
    if (bytes > spec.length) throw new Iso8583Error(`at most ${spec.length} bytes, got ${bytes}`, field);
    return value;
  }
  if (!PATTERNS[spec.type].test(value))
    throw new Iso8583Error(`"${value}" is not of type ${spec.type}`, field);
  if (spec.format === 'fixed' && value.length !== spec.length)
    throw new Iso8583Error(`must be ${spec.length} characters, got ${value.length}`, field);
  if (value.length > spec.length)
    throw new Iso8583Error(`at most ${spec.length} characters, got ${value.length}`, field);
  return value;
}
