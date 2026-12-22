// Unit tests for finding the test under the cursor in a spec.
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { configDirFor, testLineAt, testRunFor } from '../../src/spec';

const SPEC = [
  "import { test } from '@playwright/test';", // 1
  '', // 2
  "test.describe('cart', () => {", // 3
  "  test('adds an item', async () => {", // 4
  '    // body', // 5
  '  });', // 6
  '', // 7
  "  test.skip('removes it', async () => {", // 8
  '    // body', // 9
  '  });', // 10
  '});', // 11
].join('\n');

describe('the test under the cursor', () => {
  it('is the nearest test or describe declared at or above it (1-based, as Playwright counts)', () => {
    expect(testLineAt(SPEC, 4)).toBe(4); // cursor on line 5 (0-based 4) is inside "adds an item"
    expect(testLineAt(SPEC, 8)).toBe(8);
    expect(testLineAt(SPEC, 2)).toBe(3); // on the describe line: the whole group
    expect(testLineAt(SPEC, 0)).toBeUndefined();
    expect(testLineAt('it("works", () => {})', 0)).toBe(1);
    expect(testLineAt('  const test = 1;', 0)).toBeUndefined();
  });

  const root = path.resolve('/work/repo');
  const configs = new Set([path.join(root, 'packages/ui/playwright.config.ts')]);
  const exists = (p: string) => configs.has(p);

  it('runs from the nearest playwright.config, never above the workspace', () => {
    expect(configDirFor(path.join(root, 'packages/ui/tests/cart.spec.ts'), root, exists)).toBe(
      path.join(root, 'packages/ui'),
    );
    expect(configDirFor(path.join(root, 'other/a.spec.ts'), root, exists)).toBeUndefined();
  });

  it('builds the command, or says why there is none', () => {
    const file = path.join(root, 'packages/ui/tests/cart.spec.ts');
    expect(testRunFor(file, SPEC, 4, root, 'npx playwright test', exists)).toEqual({
      cwd: path.join(root, 'packages/ui'),
      commandLine: 'npx playwright test tests/cart.spec.ts:4',
    });
    expect(testRunFor(file, SPEC, 0, root, 'pnpm exec playwright test ', exists)).toMatchObject({
      commandLine: 'pnpm exec playwright test tests/cart.spec.ts',
    });
    expect(
      testRunFor(path.join(root, 'packages/ui/tests/a b;rm.spec.ts'), SPEC, 4, root, 'x', exists),
    ).toMatchObject({
      problem: expect.stringContaining('quoted'),
    });
    expect(testRunFor(path.join(root, 'other/a.spec.ts'), SPEC, 4, root, 'x', exists)).toMatchObject({
      problem: expect.stringContaining('No playwright.config'),
    });
  });
});
