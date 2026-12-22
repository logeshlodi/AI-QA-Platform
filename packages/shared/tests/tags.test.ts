// Unit tests for the tag taxonomy and checking the tags a test uses.
import { describe, expect, it } from 'vitest';
import { ALL_TAGS, requirement, scanSpec, traceability, unknownTags } from '../src/tags';

describe('tag taxonomy', () => {
  it('knows the levels, the teams and the kinds', () => {
    for (const t of ['@smoke', '@critical', '@regression', '@team-orders', '@a11y', '@ux'])
      expect(ALL_TAGS.has(t)).toBe(true);
    expect(unknownTags(['@smoke', '@smok'])).toEqual(['@smok']);
  });
  it('requirement() makes one annotation per id', () => {
    expect(requirement('SHOP-1', 'SHOP-2')).toEqual([
      { type: 'requirement', description: 'SHOP-1' },
      { type: 'requirement', description: 'SHOP-2' },
    ]);
  });
  it('reads tags and requirement ids from a spec', () => {
    const src = `test.describe('x', { tag: ['@journey', '@regression'], annotation: requirement('SHOP-1') }, () => {
      test('y', { tag: '@critical', annotation: requirement('SHOP-3', 'SHOP-4') }, async () => {});
      // an email like a@b.com in a string is not a tag
    });`;
    expect(scanSpec(src)).toEqual({
      tags: ['@journey', '@regression', '@critical'],
      requirements: ['SHOP-1', 'SHOP-3', 'SHOP-4'],
    });
  });
  it('maps each requirement to the specs that cover it, empty when none does', () => {
    const map = traceability(
      ['SHOP-1', 'SHOP-9'],
      [{ file: 'a.spec.ts', source: "annotation: requirement('SHOP-1')" }],
    );
    expect(map.get('SHOP-1')).toEqual(['a.spec.ts']);
    expect(map.get('SHOP-9')).toEqual([]);
  });
});
