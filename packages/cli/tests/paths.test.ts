// Unit tests for insideDir: file arguments stay inside their folder.
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { insideDir } from '../src/commands/paths';

describe('insideDir: file arguments stay in their folder', () => {
  const base = path.resolve('/work/packages/playwright-framework');

  it('resolves a relative path under the folder', () => {
    expect(insideDir(base, 'specs/inventory.plan.md')).toBe(path.join(base, 'specs', 'inventory.plan.md'));
    expect(insideDir(base, './tests/../tests/a.spec.ts')).toBe(path.join(base, 'tests', 'a.spec.ts'));
  });

  it('refuses a path that leaves it, by .. or by an absolute path elsewhere', () => {
    expect(() => insideDir(base, '../../.env')).toThrow(/outside/);
    expect(() => insideDir(base, path.resolve('/etc/passwd'))).toThrow(/outside/);
    // A sibling whose name starts the same is outside too.
    expect(() => insideDir(base, '../playwright-framework-evil/x')).toThrow(/outside/);
  });
});
