// Property-based tests for ISO 8583, card numbers and IBANs, checked against hundreds of inputs.
import { forAll } from '@aiqa/test-data-engine';
import { describe, expect, it } from 'vitest';
import {
  FIELDS,
  Iso8583Error,
  ibanValid,
  luhnCheckDigit,
  luhnValid,
  maskPan,
  pack,
  unpack,
  withIbanCheckDigits,
  type Iso8583Message,
} from '../src';
import type { Faker } from '@faker-js/faker';

/**
 * Property-based tests: rules that must hold for every input, checked against hundreds of inputs
 * made from a seed (forAll from the test-data engine; AIQA_SEED replays a failure). The first
 * version of these found a real bug: a corrupted byte read back as a digit (see message.ts).
 */

const CHARS: Record<string, string> = {
  n: '0123456789',
  an: 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789',
  ans: ' !#$%&()*+,-./0123456789:;<=>?@ABCXYZabcxyz[]_{}~',
  z: '0123456789=D',
};

/** A valid value for any field this module defines, built from its spec. */
function fieldValue(faker: Faker, n: number): string {
  const spec = FIELDS[n]!;
  const length = spec.format === 'fixed' ? spec.length : faker.number.int({ min: 0, max: spec.length });
  if (spec.type === 'b')
    return Buffer.from(faker.helpers.multiple(() => faker.number.int(255), { count: length }))
      .toString('hex')
      .toUpperCase();
  return faker.helpers
    .multiple(() => faker.helpers.arrayElement([...CHARS[spec.type]!]), { count: length })
    .join('');
}

const anyMessage = (faker: Faker): Iso8583Message => {
  const numbers = faker.helpers.arrayElements(Object.keys(FIELDS).map(Number), { min: 1, max: 12 });
  return {
    mti: faker.helpers.arrayElement(['0100', '0110', '0200', '0400', '0420', '0800', '0810']),
    fields: Object.fromEntries(numbers.map((n) => [n, fieldValue(faker, n)])),
  };
};

/** Unpacks, or returns the Iso8583Error; any other error fails the property. */
function tryUnpack(bytes: Buffer): Iso8583Message | Iso8583Error {
  try {
    return unpack(bytes);
  } catch (error) {
    if (error instanceof Iso8583Error) return error;
    throw error;
  }
}

describe('ISO 8583 properties', () => {
  it('any valid message survives pack then unpack unchanged', () => {
    forAll(anyMessage, (message) => expect(unpack(pack(message))).toEqual(message), { runs: 500 });
  });

  it('random bytes are either a message that packs back to the same bytes, or an Iso8583Error', () => {
    forAll(
      (faker) =>
        Buffer.from(faker.helpers.multiple(() => faker.number.int(255), { count: faker.number.int(200) })),
      (bytes) => {
        const read = tryUnpack(bytes);
        if (read instanceof Iso8583Error) return;
        expect(pack(read).equals(bytes)).toBe(true);
      },
      { runs: 1000 },
    );
  });

  it('changing any one byte of a packed message is never read back as the same message', () => {
    forAll(
      (faker) => ({
        message: anyMessage(faker),
        at: faker.number.int(10_000),
        xor: faker.number.int({ min: 1, max: 255 }),
      }),
      ({ message, at, xor }) => {
        const bytes = pack(message);
        const i = at % bytes.length;
        bytes[i]! ^= xor;
        const read = tryUnpack(bytes);
        if (read instanceof Iso8583Error) return;
        expect(read).not.toEqual(message);
      },
      { runs: 2000 },
    );
  });
});

describe('card number and IBAN properties', () => {
  it('the computed check digit always passes Luhn, and changing any one digit fails it', () => {
    forAll(
      (faker) => ({
        partial: faker.string.numeric({ length: faker.number.int({ min: 12, max: 18 }) }),
        at: faker.number.int(100),
        delta: faker.number.int({ min: 1, max: 9 }),
      }),
      ({ partial, at, delta }) => {
        const pan = partial + luhnCheckDigit(partial);
        expect(luhnValid(pan)).toBe(true);
        const i = at % pan.length;
        const changed = pan.slice(0, i) + String((Number(pan[i]) + delta) % 10) + pan.slice(i + 1);
        expect(luhnValid(changed)).toBe(false);
      },
    );
  });

  it('a masked PAN keeps its length and shows at most the first six and last four digits', () => {
    forAll(
      (faker) => faker.string.numeric({ length: faker.number.int({ min: 13, max: 19 }) }),
      (pan) => {
        const masked = maskPan(pan);
        expect(masked).toHaveLength(pan.length);
        expect(masked.replace(/\*/g, '').length).toBeLessThanOrEqual(10);
        expect(masked.slice(0, 6)).toBe(pan.slice(0, 6));
      },
    );
  });

  it('withIbanCheckDigits always gives a valid IBAN, and swapping two different neighbouring digits breaks it', () => {
    forAll(
      (faker) => ({
        country: faker.helpers.arrayElement(['DE', 'GB', 'FR', 'NL', 'IN']),
        bban: faker.string.numeric({ length: faker.number.int({ min: 12, max: 26 }) }),
      }),
      ({ country, bban }) => {
        const iban = withIbanCheckDigits(country, bban);
        expect(ibanValid(iban)).toBe(true);
        const body = iban.slice(4);
        const i = body.search(/(\d)(?!\1)\d/);
        if (i < 0) return; // every digit the same: nothing to swap
        const swapped = iban.slice(0, 4) + body.slice(0, i) + body[i + 1] + body[i] + body.slice(i + 2);
        expect(ibanValid(swapped)).toBe(false);
      },
    );
  });
});
