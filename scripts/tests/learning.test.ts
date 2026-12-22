// Unit tests for the learning track's scripts: the folder and file guide (repo-guide-lib.mjs) and
// the chapter lint (chapter-lint-lib.mjs), including that the chapter template passes its own lint.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { lintChapter, sectionsOf } from '../learning/chapter-lint-lib.mjs';
import {
  areaOf,
  importsOf,
  isCovered,
  pageName,
  purposeOf,
  resolveImport,
  summary,
} from '../learning/repo-guide-lib.mjs';

const ROOT = path.resolve(__dirname, '..', '..');
const TEMPLATE = fs.readFileSync(path.join(ROOT, 'docs', 'learning', 'chapter-template.md'), 'utf8');

describe('folder and file guide', () => {
  it('covers code and pipelines, not generated copies or dependencies', () => {
    expect(isCovered('packages/cli/src/index.ts')).toBe(true);
    expect(isCovered('.github/workflows/ci.yml')).toBe(true);
    expect(isCovered('infrastructure/docker/edge/Dockerfile')).toBe(true);
    expect(isCovered('packages/cli/src/types.d.ts')).toBe(false);
    expect(isCovered('.claude/skills/x/run.mjs')).toBe(false);
    expect(isCovered('packages/cli/node_modules/a/index.js')).toBe(false);
    expect(isCovered('infrastructure/kubernetes/chart/templates/job.yaml')).toBe(false);
  });

  it('puts a file in its package, app or top-level folder', () => {
    expect(areaOf('packages/cli/src/index.ts')).toBe('packages/cli');
    expect(areaOf('apps/web/src/app/page.tsx')).toBe('apps/web');
    expect(areaOf('.github/workflows/ci.yml')).toBe('.github/workflows');
    expect(areaOf('scripts/learning/repo-guide.mjs')).toBe('scripts');
    expect(areaOf('package.json')).toBe('(root)');
    expect(pageName('packages/cli')).toBe('packages-cli.md');
    expect(pageName('(root)')).toBe('root.md');
  });

  it('reads the opening comment after the imports, and ignores tool directives', () => {
    const ts =
      "import x from 'y';\n// eslint-disable-next-line\n// Builds the order client for the specs.\nexport const a = 1;";
    expect(purposeOf('a.ts', ts)).toBe('Builds the order client for the specs.');
    expect(purposeOf('a.sh', '#!/bin/sh\n# Makes the partner certificates for mTLS.\nset -e')).toBe(
      'Makes the partner certificates for mTLS.',
    );
    expect(purposeOf('a.ts', 'export const a = 1;')).toBeUndefined();
    expect(purposeOf('a.ts', '// short\nexport {}')).toBeUndefined();
  });

  it('resolves relative imports to files in the repository, .js to .ts', () => {
    const files = new Set(['packages/a/src/b.ts', 'packages/a/src/c/index.ts']);
    expect(importsOf("import { b } from './b.js';\nexport * from './c';")).toEqual(
      expect.arrayContaining(['./b.js', './c']),
    );
    expect(resolveImport('packages/a/src/x.ts', './b.js', files)).toBe('packages/a/src/b.ts');
    expect(resolveImport('packages/a/src/x.ts', './c', files)).toBe('packages/a/src/c/index.ts');
    expect(resolveImport('packages/a/src/x.ts', 'zod', files)).toBeUndefined();
  });
});

describe('chapter lint', () => {
  it('passes the chapter template itself', () => {
    expect(lintChapter('docs/learning/chapter-template.md', TEMPLATE)).toEqual([]);
  });

  it('leaves chapters without the template marker alone', () => {
    expect(lintChapter('docs/learning/01-locators.md', '# Locators\n\nText.')).toEqual([]);
  });

  it('names a missing concept part, with the file and line, in the error template', () => {
    const broken = TEMPLATE.replace('### Analogy\n', '### Analogies\n');
    const problems = lintChapter('c.md', broken);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(
      /^c\.md:\d+ — "Concept: the first idea" has no "### Analogy".* breaks "chapter template": .*\. Add "### Analogy"/,
    );
  });

  it('asks for a Mermaid diagram, the three voices, the About fields and the footer', () => {
    const broken = TEMPLATE.replace('```mermaid', '```text')
      .replace('**To a senior engineer:**', 'Senior:')
      .replace('- **Read time:** 25 minutes\n', '')
      .replace('## Flashcards', '## Cards');
    const problems = lintChapter('c.md', broken).join('\n');
    expect(problems).toContain('Diagram has no Mermaid block');
    expect(problems).toContain('has no "To a senior engineer"');
    expect(problems).toContain('"About this chapter" has no Read time');
    expect(problems).toContain('no "## Flashcards" after the concepts');
  });

  it('does not take a heading inside a code sample or a comment for a section', () => {
    const titles = sectionsOf('# A\n```md\n## Not a heading\n```\n<!--\n## Hidden\n-->\n## Real').map(
      (s) => s.title,
    );
    expect(titles).toEqual(['', 'A', 'Real']);
  });
});

describe('folder guide summaries', () => {
  it('keeps whole sentences that fit, and cuts one long sentence with an ellipsis', () => {
    expect(summary('Builds the client. Reads the config! Then more?', 40)).toBe(
      'Builds the client. Reads the config!',
    );
    expect(summary('One sentence only', 100)).toBe('One sentence only');
    expect(summary('x'.repeat(50), 10)).toBe(`${'x'.repeat(9)}…`);
  });

  it('finds static, side-effect, dynamic and re-exported imports', () => {
    const text = [
      "import type { A } from './a.js';",
      'import B, {\n  c,\n} from "./b";',
      "import './side-effect.css';",
      "export * from './d';",
      "const e = await import('./e');",
      "const f = require('f');",
    ].join('\n');
    expect(importsOf(text)).toEqual(['./a.js', './b', './d', './e', './side-effect.css', 'f']);
  });
});
