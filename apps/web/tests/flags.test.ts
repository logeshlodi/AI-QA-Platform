// Unit tests for feature flags: stable variants per person, weighted splits and rollouts, targets,
// and invalid flag files.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { bucket, DEFAULT_FLAGS, FlagsSchema, readFlags, variantFor, type Flags } from '../src/lib/flags';

const split: Flags = {
  'overview-lede': {
    description: 'A 50/50 test.',
    enabled: true,
    variants: [
      { name: 'control', weight: 50 },
      { name: 'action-first', weight: 50 },
    ],
    targets: { 'tester@aiqa.test': 'action-first' },
  },
};
const people = Array.from({ length: 10_000 }, (_, i) => ({ sub: `user-${i}` }));

describe('feature flags', () => {
  it('ship off: everyone sees the control while no file says otherwise', () => {
    expect(DEFAULT_FLAGS['overview-lede']!.enabled).toBe(false);
    expect(new Set(people.slice(0, 500).map((p) => variantFor(DEFAULT_FLAGS, 'overview-lede', p)))).toEqual(
      new Set(['control']),
    );
  });

  it('a flag nobody defined answers the control, so a typo never shows a variant', () => {
    expect(variantFor(split, 'overview-led', { sub: 'user-1' })).toBe('control');
  });

  it('give one person the same variant on every request', () => {
    for (const person of people.slice(0, 200)) {
      const first = variantFor(split, 'overview-lede', person);
      expect(variantFor(split, 'overview-lede', person)).toBe(first);
    }
  });

  it('split people close to the weights: 50/50 lands within two points over 10,000 people', () => {
    const shown = people.filter((p) => variantFor(split, 'overview-lede', p) === 'action-first').length;
    expect(shown / people.length).toBeGreaterThan(0.48);
    expect(shown / people.length).toBeLessThan(0.52);
  });

  it('a 90/10 split keeps about a tenth in the new variant', () => {
    const tenth: Flags = {
      'overview-lede': {
        ...split['overview-lede']!,
        variants: [
          { name: 'control', weight: 90 },
          { name: 'action-first', weight: 10 },
        ],
      },
    };
    const shown = people.filter((p) => variantFor(tenth, 'overview-lede', p) === 'action-first').length;
    expect(shown / people.length).toBeGreaterThan(0.08);
    expect(shown / people.length).toBeLessThan(0.12);
  });

  it('raising a rollout from 10 to 50 keeps everyone who already had the new variant', () => {
    const at = (weight: number): Flags => ({
      'overview-lede': {
        ...split['overview-lede']!,
        variants: [
          { name: 'control', weight: 100 - weight },
          { name: 'action-first', weight },
        ],
      },
    });
    const early = people.filter((p) => variantFor(at(10), 'overview-lede', p) === 'action-first');
    expect(early.every((p) => variantFor(at(50), 'overview-lede', p) === 'action-first')).toBe(true);
  });

  it('two flags split people independently, because the key is part of the hash', () => {
    const same = people.filter((p) => bucket('a', p.sub) < 50 === bucket('b', p.sub) < 50).length;
    expect(same / people.length).toBeGreaterThan(0.47);
    expect(same / people.length).toBeLessThan(0.53);
  });

  it('a target gets their variant whatever their bucket, matched without regard to case', () => {
    const controlPerson = people.find((p) => variantFor(split, 'overview-lede', p) === 'control')!;
    expect(variantFor(split, 'overview-lede', { ...controlPerson, email: 'Tester@AIQA.test' })).toBe(
      'action-first',
    );
  });

  it('turning a flag off sends everyone, targets too, back to the control', () => {
    const off: Flags = { 'overview-lede': { ...split['overview-lede']!, enabled: false } };
    expect(variantFor(off, 'overview-lede', { sub: 'x', email: 'tester@aiqa.test' })).toBe('control');
    expect(people.slice(0, 500).every((p) => variantFor(off, 'overview-lede', p) === 'control')).toBe(true);
  });

  it('refuse weights that do not add up to 100, repeated names, and targets of unknown variants', () => {
    const base = split['overview-lede']!;
    const bad = [
      {
        ...base,
        variants: [
          { name: 'control', weight: 60 },
          { name: 'b', weight: 30 },
        ],
      },
      {
        ...base,
        variants: [
          { name: 'control', weight: 50 },
          { name: 'control', weight: 50 },
        ],
      },
      { ...base, targets: { 'tester@aiqa.test': 'missing' } },
      { ...base, targets: { 'Tester@aiqa.test': 'action-first' } },
    ];
    for (const flag of bad) expect(FlagsSchema.safeParse({ 'overview-lede': flag }).success).toBe(false);
    expect(FlagsSchema.safeParse(split).success).toBe(true);
  });

  it('read the file over the defaults, and fall back to the defaults whole when it is missing or broken', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aiqa-flags-'));
    const file = path.join(dir, 'web-flags.json');
    expect(readFlags(file)).toEqual(DEFAULT_FLAGS);
    fs.writeFileSync(file, JSON.stringify(split));
    expect(readFlags(file)['overview-lede']!.enabled).toBe(true);
    fs.writeFileSync(
      file,
      JSON.stringify({ 'overview-lede': { ...split['overview-lede'], enabled: 'yes' } }),
    );
    expect(readFlags(file)).toEqual(DEFAULT_FLAGS);
    fs.writeFileSync(file, '{ not json');
    expect(readFlags(file)).toEqual(DEFAULT_FLAGS);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
