import { describe, expect, it } from 'vitest';
import { focusedWindow } from '../../src/emulator';

// CodeQL flagged these parsers as polynomial (js/polynomial-redos). They now use string search or
// regexes without overlapping repetition: the input shape CodeQL named, repeated 50,000 times, takes
// a few milliseconds where a quadratic match takes seconds.
const N = 50_000;
const ms = (fn: () => unknown) => {
  const started = performance.now();
  fn();
  return performance.now() - started;
};

describe('dumpsys parsing stays linear on hostile input', () => {
  it('is fast on a repeated marker', () => {
    expect(ms(() => focusedWindow('mCurrentFocus=Window{'.repeat(N)))).toBeLessThan(500);
  });
});
