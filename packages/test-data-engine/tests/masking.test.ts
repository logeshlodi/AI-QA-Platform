import { describe, expect, it } from 'vitest';
import { aCustomer, isLuhnValid, maskRecords, maskValue } from '../src';

// Test data management: synthetic data from a seed, and masked copies of real-looking records.
// The key here is a test value; real masking takes its key from the environment of whoever runs it.
const KEY = 'test-masking-key-0123456789';

describe('synthetic data', () => {
  it('gives the same records for the same seed, and different ones for another seed', () => {
    expect(aCustomer(42).buildMany(3)).toEqual(aCustomer(42).buildMany(3));
    expect(aCustomer(43).build()).not.toEqual(aCustomer(42).build());
  });
});

describe('masking', () => {
  const people = [
    {
      id: 1,
      name: 'Priya Raman',
      email: 'priya.raman@corp.example.org',
      phone: '+91 98450 12345',
      card: '4111 1111 1111 1111',
    },
    {
      id: 2,
      name: 'Arjun Mehta',
      email: 'Arjun.Mehta@corp.example.org',
      phone: '',
      card: '5500-0000-0000-0004',
    },
  ];
  const rules = { name: 'name', email: 'email', phone: 'phone', card: 'card' } as const;
  const masked = maskRecords(people, rules, KEY);

  it('keeps every field it was not told to mask, and leaves the originals alone', () => {
    expect(masked.map((m) => m.id)).toEqual([1, 2]);
    expect(people[0]!.name).toBe('Priya Raman');
  });

  it('leaves none of the original personal values in the copy', () => {
    const text = JSON.stringify(masked).toLowerCase();
    for (const fragment of ['priya', 'raman', 'arjun', 'mehta', 'corp.example.org', '98450']) {
      expect(text).not.toContain(fragment);
    }
  });

  it('masks the same value the same way everywhere, so joins between tables still hold', () => {
    const orders = maskRecords([{ email: 'PRIYA.RAMAN@corp.example.org ' }], { email: 'email' }, KEY);
    expect(orders[0]!.email).toBe(masked[0]!.email);
  });

  it('masks differently under another key, so the fake cannot be matched without it', () => {
    expect(maskValue('email', people[0]!.email, 'another-key-0123456789')).not.toBe(masked[0]!.email);
  });

  it('keeps each format: an email, the phone layout, an empty value empty', () => {
    expect(masked[0]!.email).toMatch(/^[a-z0-9]{10}@example\.com$/);
    expect(masked[0]!.phone).toMatch(/^\+\d\d \d{5} \d{5}$/);
    expect(masked[1]!.phone).toBe('');
    expect(masked[0]!.name).toMatch(/^\S+( \S+)+$/);
  });

  it('keeps a card number valid, with its length, separators and last four digits', () => {
    for (const [original, fake] of people.map((p, i) => [p.card, masked[i]!.card] as const)) {
      expect(fake).not.toBe(original);
      expect(fake.replace(/\d/g, '9')).toBe(original.replace(/\d/g, '9'));
      expect(fake.slice(-4)).toBe(original.slice(-4));
      expect(isLuhnValid(fake.replace(/\D/g, ''))).toBe(true);
    }
  });

  it('refuses a key too short to keep the fakes unguessable', () => {
    expect(() => maskRecords(people, rules, 'short')).toThrow(/at least 16/);
  });
});
