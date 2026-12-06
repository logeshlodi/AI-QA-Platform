// Exact values for the two similarity measures, so a changed formula or guard fails a test (mutation
// testing found the range checks in scoring.test.ts too loose to notice).
import { describe, expect, it } from 'vitest';
import { setSimilarity, textSimilarity } from '../src';

describe('textSimilarity: Sorensen-Dice on character bigrams', () => {
  it('exact values', () => {
    // "night" vs "nacht": bigrams ni ig gh ht / na ac ch ht; one shared (ht) of 4 + 4 → 2/8.
    expect(textSimilarity('night', 'nacht')).toBe(0.25);
    // "ab" vs "abc": ab / ab bc → 2·1 / (1 + 2)
    expect(textSimilarity('ab', 'abc')).toBeCloseTo(2 / 3);
    // repeated bigrams count once each side: "aaa" (aa aa) vs "aa" (aa) → 2·1 / (2 + 1)
    expect(textSimilarity('aaa', 'aa')).toBeCloseTo(2 / 3);
  });

  it('ignores case, trims and collapses inner spaces before comparing', () => {
    expect(textSimilarity('  PAY   now ', 'pay now')).toBe(1);
    expect(textSimilarity('Pay now', 'pay now!')).toBeCloseTo((2 * 6) / (6 + 7));
  });

  it('one character, on either side, cannot be compared: 0', () => {
    expect(textSimilarity('a', 'ab')).toBe(0);
    expect(textSimilarity('ab', 'a')).toBe(0);
    expect(textSimilarity('a', 'b')).toBe(0);
    expect(textSimilarity('x', 'x')).toBe(1); // equal text is still a match
  });
});

describe('setSimilarity: Jaccard', () => {
  it('exact values, duplicates counted once', () => {
    expect(setSimilarity(['a', 'b', 'b'], ['b', 'c'])).toBeCloseTo(1 / 3);
    expect(setSimilarity(['a'], ['a'])).toBe(1);
  });

  it('an empty side is no evidence: 0, whichever side', () => {
    expect(setSimilarity([], ['a'])).toBe(0);
    expect(setSimilarity(['a'], [])).toBe(0);
  });
});
