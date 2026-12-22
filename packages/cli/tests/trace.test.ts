// Unit tests for aiqa trace: uncovered requirements are marked and coverage is counted.
import { describe, expect, it } from 'vitest';
import path from 'node:path';
import { formatTrace, trace } from '../src/commands/trace';

describe('aiqa trace', () => {
  it('marks an uncovered requirement and counts coverage', () => {
    const text = formatTrace(
      [
        { id: 'SHOP-1', area: 'storefront', title: 'Sign in' },
        { id: 'SHOP-9', area: 'storefront', title: 'Wish lists' },
      ],
      new Map([
        ['SHOP-1', ['a.spec.ts']],
        ['SHOP-9', []],
      ]),
    );
    expect(text).toContain('  SHOP-1  Sign in\n            a.spec.ts');
    expect(text).toContain('! SHOP-9  Wish lists\n            (no test covers it yet)');
    expect(text).toContain('1 of 2 requirements covered.');
  });
  it('every requirement in this repository has a test', () => {
    expect(trace(path.resolve(__dirname, '..', '..', '..')).uncovered).toBe(0);
  });
});
