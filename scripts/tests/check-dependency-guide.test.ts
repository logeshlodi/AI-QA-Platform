// Unit tests for the dependency guide check: which packages count, what the guide documents, and the
// problems reported when the two disagree.
import { describe, expect, it } from 'vitest';
import { compare, documentedIn, packagesIn } from '../check-dependency-guide.mjs';

describe('packagesIn', () => {
  it('collects outside packages from every dependency list and leaves out our own', () => {
    const used = packagesIn([
      { dir: '.', json: { devDependencies: { prettier: 'catalog:', '@aiqa/shared': 'workspace:*' } } },
      { dir: 'packages/x', json: { dependencies: { zod: 'catalog:' }, peerDependencies: { prettier: '*' } } },
      { dir: 'packages/y', json: { dependencies: { '@logeshlodi/shared': '1.0.0' } } },
    ]);
    expect([...used.keys()].sort()).toEqual(['prettier', 'zod']);
    expect([...used.get('prettier')!]).toEqual(['.', 'packages/x']);
  });
});

describe('documentedIn', () => {
  it('reads every backticked name in a ### heading, but not under "Named in the plan, not used here"', () => {
    const md = [
      '## Testing',
      '### `vitest`, `@vitest/coverage-v8`',
      'text with `not-a-heading`',
      '## Named in the plan, not used here',
      '### `winston`',
    ].join('\n');
    expect([...documentedIn(md)].sort()).toEqual(['@vitest/coverage-v8', 'vitest']);
  });
});

describe('compare', () => {
  it('reports a missing entry with where it is used, and a stale entry', () => {
    const used = new Map([['zod', new Set(['packages/x'])]]);
    const problems = compare(used, new Set(['left-pad']));
    expect(problems).toHaveLength(2);
    expect(problems[0]).toContain('zod (used in packages/x) breaks "every dependency documented"');
    expect(problems[1]).toContain('left-pad breaks "no stale entries"');
  });

  it('reports nothing when the guide and the manifests agree', () => {
    expect(compare(new Map([['zod', new Set(['.'])]]), new Set(['zod']))).toEqual([]);
  });
});
