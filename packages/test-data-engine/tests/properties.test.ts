import { redact } from '@aiqa/shared';
import { describe, expect, it } from 'vitest';
import { compareCsv, forAll, gen, isLuhnValid, maskValue, parseCsv } from '../src';

// Properties of the data helpers: statements that hold for every input, each checked against 200
// inputs from a seed. A failure names the seed, so AIQA_SEED=<seed> replays it.
const KEY = 'test-masking-key-0123456789';

/** Writes rows as CSV, quoting every field the way RFC 4180 says. */
const toCsv = (header: string[], rows: string[][]) =>
  [header, ...rows].map((r) => r.map((cell) => `"${cell.replaceAll('"', '""')}"`).join(',')).join('\r\n');

describe('properties of the test data helpers', () => {
  it('parseCsv reads back any table written with RFC 4180 quoting', () => {
    forAll(
      (faker) => {
        const width = faker.number.int({ min: 1, max: 4 });
        const header = Array.from({ length: width }, (_, i) => `c${i}`);
        const rows = Array.from({ length: faker.number.int({ min: 1, max: 5 }) }, () =>
          // A row of empty or blank cells only is skipped as an empty line, so each row has a letter.
          header.map((_, i) => (i === 0 ? 'k' : '') + gen.awkwardText(faker)),
        );
        return { header, rows };
      },
      ({ header, rows }) => {
        const parsed = parseCsv(toCsv(header, rows));
        expect(parsed).toEqual(rows.map((r) => Object.fromEntries(header.map((h, i) => [h, r[i]]))));
      },
    );
  });

  it('compareCsv finds no difference between a table and the same rows in another order', () => {
    forAll(
      (faker) => {
        const rows = Array.from({ length: faker.number.int({ min: 1, max: 6 }) }, (_, i) => [
          `SKU-${i}`,
          String(faker.number.int({ min: 1, max: 9999 })),
          faker.commerce.productName(),
        ]);
        return { rows, shuffled: faker.helpers.shuffle([...rows]) };
      },
      ({ rows, shuffled }) => {
        const header = ['sku', 'price', 'name'];
        expect(compareCsv(toCsv(header, rows), toCsv(header, shuffled), { key: 'sku' })).toEqual([]);
      },
    );
  });

  it('a masked card number keeps its layout and last four digits, passes Luhn and is the same every time', () => {
    forAll(gen.cardNumber, (card) => {
      const masked = maskValue('card', card, KEY);
      expect(masked.replace(/\d/g, '0')).toBe(card.replace(/\d/g, '0'));
      expect(masked.slice(-4)).toBe(card.slice(-4));
      expect(isLuhnValid(masked.replace(/\D/g, ''))).toBe(true);
      expect(maskValue('card', card, KEY)).toBe(masked);
    });
  });

  it('redact gives the same placeholder for the same value and keeps every other value', () => {
    forAll(
      (faker) => ({ id: faker.string.uuid(), note: gen.awkwardText(faker), count: faker.number.int(1000) }),
      ({ id, note, count }) => {
        const out = redact({ a: id, b: { again: id.toUpperCase(), note, count } }) as {
          a: string;
          b: { again: string; note: string; count: number };
        };
        expect(out.a).toBe('<uuid-1>');
        expect(out.b.again).toBe(out.a);
        expect(out.b.note).toBe(note);
        expect(out.b.count).toBe(count);
      },
    );
  });
});
