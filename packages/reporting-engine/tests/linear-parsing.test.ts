import { describe, expect, it } from 'vitest';
import { injectNav } from '../src/hub';

// CodeQL flagged these parsers as polynomial (js/polynomial-redos). They now use string search or
// regexes without overlapping repetition: the input shape CodeQL named, repeated 50,000 times, takes
// a few milliseconds where a quadratic match takes seconds.
const N = 50_000;
const ms = (fn: () => unknown) => {
  const started = performance.now();
  fn();
  return performance.now() - started;
};

describe('the report hub stays linear on hostile input', () => {
  it('replaces the old navigation bar as before', () => {
    expect(
      injectNav('<body class="x"><nav id="aiqa-hub-nav">old</nav><p>hi</p></body>', '<nav>new</nav>'),
    ).toBe('<body class="x"><nav>new</nav><p>hi</p></body>');
  });
  it('is fast on unclosed tags', () => {
    expect(ms(() => injectNav('<nav id="aiqa-hub-nav"'.repeat(N), '<nav></nav>'))).toBeLessThan(500);
    expect(ms(() => injectNav('<body'.repeat(N), '<nav></nav>'))).toBeLessThan(500);
  });
});
