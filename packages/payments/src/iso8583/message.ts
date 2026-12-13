import { checkField, FIELDS, Iso8583Error } from './fields';

/**
 * Packing and unpacking ISO 8583:1987 messages in the common ASCII layout:
 *
 *   MTI (4 ASCII digits) | primary bitmap (8 bytes) | [secondary bitmap (8 bytes)] | data elements
 *
 * Bit 1 of the primary bitmap says a secondary bitmap follows (fields 65 to 128). Numeric and text
 * fields are ASCII; variable fields carry an ASCII length prefix; binary fields are raw bytes.
 */
export interface Iso8583Message {
  mti: string;
  /** Data elements by number. Binary ones are upper-case hex. */
  fields: Record<number, string>;
}

/**
 * The MTI's four digits: version (0 = 1987), class (1 authorisation, 2 financial, 4 reversal,
 * 8 network management, ...), function (0 request, 1 response, 2 advice, ...), origin.
 */
export function checkMti(mti: string): string {
  if (!/^0[1-8][0-5][0-5]$/.test(mti))
    throw new Iso8583Error(
      `MTI "${mti}" is not a 1987 message type (0, class 1-8, function 0-5, origin 0-5)`,
    );
  return mti;
}

/** The bitmap(s) for a set of field numbers, as bytes. Adds the secondary bitmap when any field is over 64. */
export function bitmapFor(numbers: number[]): Buffer {
  const secondary = numbers.some((n) => n > 64);
  const bitmap = Buffer.alloc(secondary ? 16 : 8);
  const set = (n: number) => {
    bitmap[Math.floor((n - 1) / 8)]! |= 0x80 >> ((n - 1) % 8);
  };
  if (secondary) set(1);
  for (const n of numbers) {
    if (n < 2 || n > 128 || n === 65) throw new Iso8583Error(`field ${n} cannot be carried in a bitmap`);
    set(n);
  }
  return bitmap;
}

/** The field numbers a bitmap says are present (bit 1, the secondary-bitmap flag, is not a field). */
export function fieldsInBitmap(bitmap: Buffer): number[] {
  const present: number[] = [];
  for (let n = 2; n <= bitmap.length * 8; n++)
    if (bitmap[Math.floor((n - 1) / 8)]! & (0x80 >> ((n - 1) % 8))) present.push(n);
  return present;
}

function packField(n: number, value: string): Buffer {
  const spec = FIELDS[n]!;
  checkField(n, value);
  const body = spec.type === 'b' ? Buffer.from(value, 'hex') : Buffer.from(value, 'ascii');
  if (spec.format === 'fixed') return body;
  const digits = spec.format === 'LLVAR' ? 2 : 3;
  return Buffer.concat([Buffer.from(String(body.length).padStart(digits, '0'), 'ascii'), body]);
}

/** The message as bytes. Fields are written in number order, whatever order they were given in. */
export function pack(message: Iso8583Message): Buffer {
  checkMti(message.mti);
  const numbers = Object.keys(message.fields)
    .map(Number)
    .sort((a, b) => a - b);
  return Buffer.concat([
    Buffer.from(message.mti, 'ascii'),
    bitmapFor(numbers),
    ...numbers.map((n) => packField(n, message.fields[n]!)),
  ]);
}

/**
 * Reads a message back from bytes; every field is checked as it is read, and nothing may be left over.
 * Bytes are decoded as latin1, not 'ascii': Node's ascii decoder drops each byte's top bit, which
 * would read a corrupted 0xB0 as '0' and let a damaged message through (found by a property test).
 */
export function unpack(bytes: Buffer): Iso8583Message {
  if (bytes.length < 12) throw new Iso8583Error(`a message needs at least 12 bytes, got ${bytes.length}`);
  const mti = checkMti(bytes.subarray(0, 4).toString('latin1'));
  const hasSecondary = (bytes[4]! & 0x80) !== 0;
  const bitmapEnd = 4 + (hasSecondary ? 16 : 8);
  if (bytes.length < bitmapEnd) throw new Iso8583Error('the secondary bitmap is cut short');
  let at = bitmapEnd;
  const fields: Record<number, string> = {};
  for (const n of fieldsInBitmap(bytes.subarray(4, bitmapEnd))) {
    const spec = FIELDS[n];
    if (!spec) throw new Iso8583Error(`the bitmap names field ${n}, which this module does not define`);
    let length = spec.length;
    if (spec.format !== 'fixed') {
      const digits = spec.format === 'LLVAR' ? 2 : 3;
      const prefix = bytes.subarray(at, at + digits).toString('latin1');
      if (!/^\d+$/.test(prefix) || prefix.length !== digits)
        throw new Iso8583Error(`length prefix "${prefix}" is not ${digits} digits`, n);
      length = Number(prefix);
      at += digits;
    }
    if (at + length > bytes.length)
      throw new Iso8583Error(`needs ${length} bytes, ${bytes.length - at} left`, n);
    const raw = bytes.subarray(at, at + length);
    fields[n] = checkField(n, spec.type === 'b' ? raw.toString('hex').toUpperCase() : raw.toString('latin1'));
    at += length;
  }
  if (at !== bytes.length) throw new Iso8583Error(`${bytes.length - at} bytes left after the last field`);
  return { mti, fields };
}

/** The fields each message type must carry (the common core; a network adds its own). */
export const MANDATORY: Readonly<Record<string, readonly number[]>> = {
  '0100': [2, 3, 4, 7, 11, 22, 41, 42, 49],
  '0110': [3, 4, 7, 11, 39, 41],
  '0400': [2, 3, 4, 7, 11, 41, 49, 90],
  '0410': [3, 4, 7, 11, 39, 41],
  '0800': [7, 11, 70],
  '0810': [7, 11, 39, 70],
};

/** Problems with a message's content beyond field formats: missing mandatory fields, a PAN that fails Luhn. */
export function validate(message: Iso8583Message, luhn: (pan: string) => boolean): string[] {
  const problems: string[] = [];
  try {
    checkMti(message.mti);
  } catch (error) {
    problems.push((error as Error).message);
  }
  for (const n of MANDATORY[message.mti] ?? [])
    if (message.fields[n] === undefined)
      problems.push(`field ${n} (${FIELDS[n]!.name}) is mandatory in ${message.mti}`);
  for (const [key, value] of Object.entries(message.fields)) {
    try {
      checkField(Number(key), value);
    } catch (error) {
      problems.push((error as Error).message);
    }
  }
  const pan = message.fields[2];
  if (pan !== undefined && /^\d{12,19}$/.test(pan) && !luhn(pan))
    problems.push('field 2 (PAN) fails the Luhn check');
  return problems;
}
