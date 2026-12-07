import { describe, expect, it } from 'vitest';
import { parsePlan } from '../src';

// CodeQL flagged these parsers as polynomial (js/polynomial-redos). They now use string search or
// regexes without overlapping repetition: the input shape CodeQL named, repeated 50,000 times, takes
// a few milliseconds where a quadratic match takes seconds.
const N = 50_000;
const ms = (fn: () => unknown) => {
  const started = performance.now();
  fn();
  return performance.now() - started;
};

describe('plan parsing stays linear on hostile input', () => {
  it('reads a plan as before', () => {
    const plan = parsePlan(
      '# Cart\n\n## Application Overview\n\nThe cart page.\n\nPage: https://example.test/cart\n\n## Test Scenarios\n\n### 1. Add an item\n\n#### Steps\n1. Click add\n\n#### Expected\n- One item\n',
    );
    expect(plan.title).toBe('Cart');
    expect(plan.scenarios.map((s) => s.title)).toEqual(['Add an item']);
  });
  it('is fast on long runs of spaces and line breaks', () => {
    expect(ms(() => parsePlan(`## Application Overview${' '.repeat(N)}x`))).toBeLessThan(500);
    expect(ms(() => parsePlan(`## Test Scenarios\n${'\n '.repeat(N)}`))).toBeLessThan(500);
    expect(ms(() => parsePlan(`## Test Scenarios\n#### 9.9${' '.repeat(N)}`))).toBeLessThan(500);
  });
});
