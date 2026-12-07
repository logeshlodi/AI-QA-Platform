import { describe, expect, it } from 'vitest';
import { isPatchable } from '../src/patch';

// CodeQL flagged these parsers as polynomial (js/polynomial-redos). They now use string search or
// regexes without overlapping repetition: the input shape CodeQL named, repeated 50,000 times, takes
// a few milliseconds where a quadratic match takes seconds.
const N = 50_000;
const ms = (fn: () => unknown) => {
  const started = performance.now();
  fn();
  return performance.now() - started;
};

describe('patchable paths stays linear on hostile input', () => {
  it('accepts the same files as before', () => {
    expect(isPatchable('packages/x/src/pages/cart.page.ts')).toBe(true);
    expect(isPatchable('src/flows/checkout/pay.ts')).toBe(true);
    expect(isPatchable('src/pages/cart.page.js')).toBe(false);
    expect(isPatchable('lib/pages/cart.ts')).toBe(false);
    expect(isPatchable('src/pages.ts')).toBe(false);
  });
  it('is fast on repeated folders', () => {
    expect(ms(() => isPatchable(`src/pages/${'/src/flows/'.repeat(N)}`))).toBeLessThan(500);
  });
});
