import { describe, expect, it } from 'vitest';
import {
  matchesIfMatch,
  parseOrderListQuery,
  parseProductCsv,
  PendingOrders,
  PRODUCT_CSV_HEADER,
  routeOf,
} from '../src/http-behaviour';

// The pure parts of the HTTP features added for Phase 9: optimistic locking (If-Match), filtering
// and sorting a customer's orders, the CSV upload, and the record of orders still pending after a
// 202. The data suite checks the same behaviour through the running service.

describe('matchesIfMatch', () => {
  it('lets a write through only for the current ETag, compared strongly', () => {
    expect(matchesIfMatch('"abc"', '"abc"')).toBe(true);
    expect(matchesIfMatch('"old", "abc"', '"abc"')).toBe(true);
    expect(matchesIfMatch('"old"', '"abc"')).toBe(false);
    expect(matchesIfMatch('W/"abc"', '"abc"'), 'a weak tag never matches for a write').toBe(false);
  });

  it('* means "only if it exists"', () => {
    expect(matchesIfMatch('*', '"abc"')).toBe(true);
    expect(matchesIfMatch('*', undefined)).toBe(false);
    expect(matchesIfMatch('"abc"', undefined)).toBe(false);
  });
});

describe('parseOrderListQuery', () => {
  const parse = (q: string) => parseOrderListQuery(new URLSearchParams(q));

  it('defaults to 20 a page, newest first, every status', () => {
    expect(parse('')).toEqual({ ok: true, limit: 20, oldestFirst: false });
  });

  it('reads a status filter and the sort', () => {
    expect(parse('status=rejected&sort=createdAt&limit=5&after=x')).toEqual({
      ok: true,
      limit: 5,
      after: 'x',
      status: 'rejected',
      oldestFirst: true,
    });
  });

  it('refuses what it does not know, by name, instead of ignoring it', () => {
    expect(parse('stauts=confirmed')).toEqual({ ok: false, error: 'unknown query parameter: stauts' });
    expect(parse('status=pending')).toMatchObject({
      ok: false,
      error: 'status must be confirmed or rejected',
    });
    expect(parse('sort=price')).toMatchObject({ ok: false });
    expect(parse('limit=0')).toMatchObject({ ok: false });
  });
});

describe('parseProductCsv', () => {
  const ok = () => undefined;

  it('reads quoted fields with commas and doubled quotes', () => {
    const csv = `${PRODUCT_CSV_HEADER}\nMUG-1,"Mug, large ""blue""",1200,5\r\n\nTEE-2,Tee,2500,0\n`;
    expect(parseProductCsv(csv, ok)).toEqual({
      ok: true,
      products: [
        { line: 2, sku: 'MUG-1', name: 'Mug, large "blue"', priceCents: 1200, stock: 5 },
        { line: 4, sku: 'TEE-2', name: 'Tee', priceCents: 2500, stock: 0 },
      ],
      refused: [],
    });
  });

  it('refuses bad lines by number and keeps the rest', () => {
    const check = (p: { priceCents: number }) =>
      p.priceCents < 1 ? 'priceCents must be at least 1' : undefined;
    const csv = [
      PRODUCT_CSV_HEADER,
      'A,One,100,1',
      'B,Two,0,1',
      'C,"open,9,1',
      'D,Four,,1',
      'A,Again,100,1',
    ].join('\n');
    const result = parseProductCsv(csv, check);
    expect(result).toEqual({
      ok: true,
      products: [{ line: 2, sku: 'A', name: 'One', priceCents: 100, stock: 1 }],
      refused: [
        { line: 3, reason: 'priceCents must be at least 1' },
        { line: 4, reason: 'expected 4 fields' },
        { line: 5, reason: 'priceCents and stock are required' },
        { line: 6, reason: 'sku A is already on an earlier line' },
      ],
    });
  });

  it('refuses a file without the header line', () => {
    expect(parseProductCsv('MUG-1,Mug,1200,5', ok)).toEqual({
      ok: false,
      error: `the first line must be ${PRODUCT_CSV_HEADER}`,
    });
  });
});

describe('PendingOrders', () => {
  it('remembers an accepted order until it is done, or for its time to live', () => {
    let now = 0;
    const pending = new PendingOrders(1000, 10, () => now);
    pending.add('a');
    pending.add('b');
    pending.done('a');
    expect([pending.has('a'), pending.has('b')]).toEqual([false, true]);
    now = 1001;
    expect(pending.has('b')).toBe(false);
  });

  it('keeps at most `max`, dropping the oldest first', () => {
    const pending = new PendingOrders(60_000, 2);
    for (const id of ['a', 'b', 'c']) pending.add(id);
    expect([pending.has('a'), pending.has('b'), pending.has('c'), pending.size]).toEqual([
      false,
      true,
      true,
      2,
    ]);
  });
});

describe('routeOf', () => {
  it('names the route, never the id, so a metric has one series per route', () => {
    const id = '0b6f4a50-6a39-4a8e-9a39-3a8b5f1f3c11';
    expect(routeOf(`/orders/${id}`)).toBe('/orders/:id');
    expect(routeOf(`/orders/${id}/status`)).toBe('/orders/:id/status');
    expect(routeOf(`/customers/${id}/orders?limit=5`)).toBe('/customers/:id/orders');
    expect(routeOf('/products/MUG-01')).toBe('/products/:sku');
    expect(routeOf('/products/import')).toBe('/products/import');
    expect(routeOf('/readyz')).toBe('/readyz');
    expect(routeOf("/customers/' OR 1=1/orders")).toBe('other');
  });
});
