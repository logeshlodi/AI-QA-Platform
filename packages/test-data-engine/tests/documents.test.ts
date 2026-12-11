import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { compareCsv, compareText } from '../src';

// Document and file comparison: an export against the file it should equal, with every difference
// named. The files are in tests/documents.
const file = (name: string) => fs.readFileSync(path.join(__dirname, 'documents', name), 'utf8');
const products = { key: 'sku', ignore: ['exported_at'], tolerance: 0.005 };

describe('comparing CSV exports', () => {
  it('matches an export with the rows and columns in another order and the same values', () => {
    expect(compareCsv(file('expected-products.csv'), file('same-products-reordered.csv'), products)).toEqual(
      [],
    );
  });

  it('names each changed cell, missing row and extra row', () => {
    expect(compareCsv(file('expected-products.csv'), file('changed-products.csv'), products)).toEqual([
      'row SKU-1, column price: expected 29.99, got 29.98',
      'row SKU-2 is missing',
      'row SKU-4 is not expected',
    ]);
  });

  it('names a column that is missing or added', () => {
    const fewer = 'sku,name,price\nSKU-1,Backpack,29.99\n';
    const more = 'sku,name,price,colour\nSKU-1,Backpack,29.99,black\n';
    expect(compareCsv(fewer, more, { key: 'sku' })).toEqual(['column colour is not expected']);
    expect(compareCsv(more, fewer, { key: 'sku' })).toEqual(['column colour is missing']);
  });

  it('compares by position when rows have no key', () => {
    expect(compareCsv('a,b\n1,2\n3,4\n', 'a,b\n1,2\n3,5\n')).toEqual(['row 3, column b: expected 4, got 5']);
  });
});

describe('comparing text documents', () => {
  const masks = [/\d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC/, /[0-9a-f]{8}-[0-9a-f-]{27}/];

  it('matches once the parts meant to change are masked', () => {
    const today = file('expected-receipt.txt')
      .replace('2026-12-01 09:00', '2026-12-11 10:30')
      .replace('0b6f4a50-6a39-4a8e-9a39-3a8b5f1f3c11', '7d1c9e2a-1b2c-4d3e-8f90-112233445566');
    expect(compareText(file('expected-receipt.txt'), today, masks)).toEqual([]);
    // Without the masks, the same two documents differ on exactly those lines.
    expect(compareText(file('expected-receipt.txt'), today)).toHaveLength(2);
  });

  it('names a changed, a missing and an added line', () => {
    const changed = file('expected-receipt.txt').replace('Total          59.98', 'Total          59.99');
    expect(compareText(file('expected-receipt.txt'), changed, masks)).toEqual([
      'line 5: expected "Total          59.98", got "Total          59.99"',
    ]);
    expect(compareText('a\nb\n', 'a\n', masks)).toEqual(['line 2 is missing: b']);
    expect(compareText('a\n', 'a\nb\n')).toEqual(['line 2 is not expected: b']);
  });
});
