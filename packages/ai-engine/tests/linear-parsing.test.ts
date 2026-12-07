import { describe, expect, it } from 'vitest';
import { isAssertionFailure } from '../src';

// CodeQL flagged these parsers as polynomial (js/polynomial-redos). They now use string search or
// regexes without overlapping repetition: the input shape CodeQL named, repeated 50,000 times, takes
// a few milliseconds where a quadratic match takes seconds.
const N = 50_000;
const ms = (fn: () => unknown) => {
  const started = performance.now();
  fn();
  return performance.now() - started;
};

describe('assertion matching stays linear on hostile input', () => {
  it('finds assertion failures as before', () => {
    expect(isAssertionFailure('Error: expect(locator).toHaveText(expected) failed')).toBe(true);
    expect(isAssertionFailure('Expected: 3\nReceived: 4')).toBe(true);
    expect(isAssertionFailure('Expected 3\n\nmore\nReceived 4')).toBe(false);
    expect(isAssertionFailure('net::ERR_CONNECTION_REFUSED')).toBe(false);
  });
  it('is fast on repeated prefixes', () => {
    expect(ms(() => isAssertionFailure('expect('.repeat(N)))).toBeLessThan(500);
    expect(ms(() => isAssertionFailure(`expected${'a'.repeat(N)}`))).toBeLessThan(500);
  });
});
