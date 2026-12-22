// Unit tests for redact, which hides secrets and personal data in text.
import { describe, expect, it } from 'vitest';
import { redact, snapshotText } from '../src/redact';

describe('redact', () => {
  const id = '0b6f4a50-6a39-4a8e-9a39-3a8b5f1f3c11';
  const other = '7d1c9e2a-1b2c-4d3e-8f90-112233445566';

  it('numbers each distinct id, and gives the same id the same placeholder wherever it appears', () => {
    expect(redact({ id, customerId: other, instance: `/orders/${id}`, again: id.toUpperCase() })).toEqual({
      again: '<uuid-1>',
      customerId: '<uuid-2>',
      id: '<uuid-1>',
      instance: '/orders/<uuid-1>',
    });
  });

  it('replaces timestamps and the values a test names, and keeps every other value', () => {
    expect(
      redact(
        { createdAt: '2026-12-11T10:00:00.123Z', sku: 'SKU-48213-A', totalCents: 2998, status: 'confirmed' },
        { values: { 'SKU-48213-A': 'sku' } },
      ),
    ).toEqual({ createdAt: '<time-1>', sku: '<sku-1>', status: 'confirmed', totalCents: 2998 });
  });

  it('sorts keys at every level, so the same body always gives the same text', () => {
    const a = snapshotText({ b: 1, a: { d: [{ z: 1, y: 2 }], c: null } });
    const b = snapshotText({ a: { c: null, d: [{ y: 2, z: 1 }] }, b: 1 });
    expect(a).toBe(b);
    expect(a).toBe(
      '{\n  "a": {\n    "c": null,\n    "d": [\n      {\n        "y": 2,\n        "z": 1\n      }\n    ]\n  },\n  "b": 1\n}\n',
    );
  });

  it('leaves the original untouched', () => {
    const body = { id, lines: [{ sku: 'X' }] };
    redact(body);
    expect(body).toEqual({ id, lines: [{ sku: 'X' }] });
  });
});
