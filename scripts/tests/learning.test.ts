// Unit tests for the learning track's scripts: the folder and file guide (repo-guide-lib.mjs) and
// the chapter lint (chapter-lint-lib.mjs), including that the chapter template passes its own lint.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { lintChapter, sectionsOf } from '../learning/chapter-lint-lib.mjs';
import {
  fixWriting,
  lintWriting,
  MAX_SENTENCE_WORDS,
  parseGlossary,
  sentencesOf,
  slugOf,
} from '../learning/writing-lint-lib.mjs';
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

describe('writing rules', () => {
  const glossary = parseGlossary(
    [
      '### CI',
      '',
      '_Also: continuous integration_',
      '',
      'Continuous integration: …',
      '',
      '### Test case',
      '',
      '_Also: test cases_',
      '',
      '### Bug',
      '',
      '### Bug report',
      '',
      '### Node.js',
    ].join('\n'),
  );
  const HREF = '../glossary.md';
  const lint = (md: string) => lintWriting('c.md', `Chapter-template: v1\n\n${md}`, glossary, HREF);

  it('reads glossary entries, their other forms and their anchors', () => {
    expect(glossary.map((e) => e.slug)).toEqual(['ci', 'test-case', 'bug', 'bug-report', 'nodejs']);
    expect(glossary[0]!.forms).toEqual(['CI', 'continuous integration']);
    expect(slugOf('Data-driven testing')).toBe('data-driven-testing');
  });

  it('passes a chapter whose terms are linked at first use and whose sentences are short', () => {
    const md = `A [test case](${HREF}#test-case) runs in [CI](${HREF}#ci). Another test case runs in CI too.`;
    expect(lint(md)).toEqual([]);
  });

  it('asks for a link at the first use of a glossary term, in the error template', () => {
    const [problem] = lint('Write a test case. Then a second test case.');
    expect(problem).toMatch(
      /^c\.md:3 — "test case" \(first use\) breaks "terms linked to the glossary at first use": .*\. Link it: \[test case\]\(\.\.\/glossary\.md#test-case\)/,
    );
  });

  it('takes the longest term at a place: a bug report is not a use of "bug"', () => {
    const problems = lint(`Write a [bug report](${HREF}#bug-report).`);
    expect(problems).toEqual([]);
  });

  it('does not count a term in code, a heading, or a link to another page', () => {
    const md = '## Test case\n\n`test case` and [Writing a test case](04-writing.md).';
    expect(lint(md)).toEqual([]);
  });

  it('flags a sentence over the limit, and counts a table cell on its own', () => {
    const long = Array.from({ length: MAX_SENTENCE_WORDS + 1 }, (_, i) => `w${i}`).join(' ');
    expect(lint(`${long}.`)[0]).toContain(`a ${MAX_SENTENCE_WORDS + 1}-word sentence`);
    const row = `| ${Array.from({ length: 20 }, () => 'a').join(' ')} | ${Array.from({ length: 20 }, () => 'b').join(' ')} |`;
    expect(lint(row)).toEqual([]);
  });

  it('ends a sentence after a closing quote or bracket', () => {
    expect(sentencesOf('He said "stop here." Then he left. (A note.) Next one.')).toEqual([
      'He said "stop here."',
      'Then he left.',
      '(A note.)',
      'Next one.',
    ]);
  });

  it('wants an abbreviation written out at first use, unless the glossary has it', () => {
    expect(lint('Use the SUT first.')[0]).toContain('"SUT" (first use) breaks "no unexplained abbreviation"');
    expect(lint('Use the SUT (system under test) first. The SUT again.')).toEqual([]);
    expect(lint('The system under test (SUT) first.')).toEqual([]);
    expect(lint('Ids such as SHOP-1 and .NET are not abbreviations to explain.')).toEqual([]);
  });

  it('links the first use of each term with --fix, and leaves code and other links alone', () => {
    const md = 'Chapter-template: v1\n\nA test case in CI, on Node.js. `test case`. [Bug](x.md). A bug.';
    expect(fixWriting(md, glossary, HREF)).toBe(
      `Chapter-template: v1\n\nA [test case](${HREF}#test-case) in [CI](${HREF}#ci), on [Node.js](${HREF}#nodejs). \`test case\`. [Bug](x.md). A [bug](${HREF}#bug).`,
    );
  });
});

describe('the plain-English check of every docs page', () => {
  it('counts sentences over the limit, outside code and tables', async () => {
    const { longSentencesIn } = await import('../learning/writing-lint-lib.mjs');
    const long = Array.from({ length: 31 }, (_, i) => `word${i}`).join(' ') + '.';
    const md = ['# A page', '', `Short one. ${long}`, '', '```', long, '```'].join('\n');
    expect(longSentencesIn(md)).toHaveLength(1);
  });

  it('fails a page that got worse, a new page with long sentences, and a spare allowance', async () => {
    const { compareToBaseline } = await import('../learning/writing-lint-lib.mjs');
    const problems = compareToBaseline(
      { 'docs/a.md': 3, 'docs/new.md': 1, 'docs/b.md': 0 },
      { 'docs/a.md': 2, 'docs/b.md': 1, 'docs/gone.md': 4 },
      'baseline.json',
    );
    expect(problems.map((p) => p.match(/breaks "([^"]+)"/)![1])).toEqual([
      'plain English',
      'plain English',
      'the list only shrinks',
      'the list only shrinks',
    ]);
  });

  it('passes when every page is within its allowance', async () => {
    const { compareToBaseline } = await import('../learning/writing-lint-lib.mjs');
    expect(compareToBaseline({ 'docs/a.md': 2 }, { 'docs/a.md': 2 }, 'baseline.json')).toEqual([]);
  });
});

describe('tests named after a file', () => {
  it('finds the tests named after a source file in its own area, and none for an index', async () => {
    const { testsNamedFor } = await import('../learning/repo-guide-lib.mjs');
    const tests = [
      'packages/shared/tests/redact.test.ts',
      'packages/shared/tests/redact.live.test.ts',
      'packages/shared/tests/redactor.test.ts',
      'packages/cli/tests/redact.test.ts',
      'packages/shared/tests/index.test.ts',
    ];
    expect(testsNamedFor('packages/shared/src/redact.ts', tests)).toEqual([
      'packages/shared/tests/redact.test.ts',
      'packages/shared/tests/redact.live.test.ts',
    ]);
    expect(testsNamedFor('packages/shared/src/index.ts', tests)).toEqual([]);
  });
});

describe('repository diagrams', () => {
  it('draws workspace packages in their group with an arrow to each workspace dependency', async () => {
    const { workspaceGraph } = await import('../learning/repo-guide-lib.mjs');
    const graph = workspaceGraph([
      { name: '@aiqa/web', dir: 'apps/web', deps: ['@aiqa/shared', 'left-pad'] },
      { name: '@aiqa/shared', dir: 'packages/shared', deps: [] },
    ]);
    expect(graph).toContain('subgraph apps');
    expect(graph).toContain('n__aiqa_shared["@aiqa/shared"]');
    expect(graph).toContain('n__aiqa_web --> n__aiqa_shared');
    expect(graph).not.toContain('left_pad');
  });

  it('draws the top-level folders with their areas, leaving the root files out', async () => {
    const { folderGraph } = await import('../learning/repo-guide-lib.mjs');
    const graph = folderGraph(['(root)', 'docs', 'packages/shared']);
    expect(graph).toContain('root --> n_docs["docs/"]');
    expect(graph).toContain('n_packages --> n_packages_shared["shared"]');
    expect(graph).not.toContain('(root)');
  });
});

describe('the per-file guide', () => {
  it('walks through the exports in order, with the first sentence of each doc comment', async () => {
    const { walkthroughOf } = await import('../learning/repo-guide-lib.mjs');
    const text = [
      '/** Reads the config. Then more detail. */',
      'export function readConfig() {}',
      'export const LIMIT = 3;',
      '/**',
      ' * Builds the page.',
      ' * @param x the thing',
      ' */',
      'export class Page {}',
    ].join('\n');
    expect(walkthroughOf(text)).toEqual([
      { name: 'readConfig', doc: 'Reads the config. Then more detail.' },
      { name: 'LIMIT', doc: '' },
      { name: 'Page', doc: 'Builds the page.' },
    ]);
  });

  it('reads each question with the files it points at from a bank source', async () => {
    const { questionsOf } = await import('../learning/repo-guide-lib.mjs');
    const source = [
      'export const QUESTIONS = [',
      '  {',
      "    id: 'framework-1',",
      "    question: 'What is a fixture, and why isn\\'t beforeEach enough?',",
      "    files: ['packages/a.ts', 'docs/b.md'],",
      '  },',
      '];',
    ].join('\n');
    expect(questionsOf(source)).toEqual([
      {
        id: 'framework-1',
        question: "What is a fixture, and why isn't beforeEach enough?",
        files: ['packages/a.ts', 'docs/b.md'],
      },
    ]);
  });
});

describe('chapter questions for the interview bank', () => {
  const chapter = [
    '# Docker 1: images',
    '',
    '- **Difficulty:** Beginner to intermediate',
    '',
    '## Concept: images',
    '',
    '### Questions',
    '',
    '- **Interview:** Image or container: which one runs?',
    '  <details><summary>Answer</summary>The container.</details>',
    '- **Scenario:** Tests cannot reach the database. What do you check?',
    '  <details><summary>Answer</summary>That the port was published.</details>',
    '',
    '## Quiz',
    '',
    '1. What does `--rm` do? <details><summary>Answer</summary>Deletes the container on exit.</details>',
  ].join('\n');

  it('reads concept questions and the quiz, with levels from the difficulty line and kinds from the label', async () => {
    const { questionsIn } = await import('../learning/chapter-questions.mjs');
    const found = questionsIn('courses/docker/01-images.md', chapter);
    expect(
      found.map((q: { question: string; level: string; kind: string }) => [q.question, q.level, q.kind]),
    ).toEqual([
      ['Image or container: which one runs?', 'beginner', 'concept'],
      ['Tests cannot reach the database. What do you check?', 'intermediate', 'scenario'],
      ['What does `--rm` do?', 'beginner', 'concept'],
    ]);
    expect(found[0]).toMatchObject({
      topic: 'platform',
      outline: ['The container.'],
      files: ['docs/learning/courses/docker/01-images.md'],
    });
  });

  it('gives a stable id from the chapter and the question', async () => {
    const { idOf } = await import('../learning/chapter-questions.mjs');
    expect(idOf('platform', 'a.md', 'Q?')).toBe(idOf('platform', 'a.md', 'Q?'));
    expect(idOf('platform', 'a.md', 'Q?')).not.toBe(idOf('platform', 'b.md', 'Q?'));
    expect(idOf('platform', 'a.md', 'Q?')).toMatch(/^platform-\d{7}$/);
  });

  it('calls a scenario about something going wrong a debugging question', async () => {
    const { kindOf } = await import('../learning/chapter-questions.mjs');
    expect(kindOf('Scenario', 'A test fails on CI only. Why?')).toBe('debugging');
    expect(kindOf('Coding', 'Run one shard.')).toBe('coding');
  });
});
