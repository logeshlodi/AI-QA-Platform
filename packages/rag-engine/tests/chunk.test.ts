// Unit tests for chunking Markdown, TypeScript, JSONL and documents.
import { describe, expect, it } from 'vitest';
import { chunkDocument, chunkJsonl, chunkMarkdown, chunkTypeScript, embeddingText } from '@aiqa/rag-engine';
import type { SourceDocument } from '@aiqa/rag-engine';

describe('chunkMarkdown', () => {
  it('splits at headings and keeps the heading path', () => {
    const md =
      '# Guide\n\nIntro.\n\n## Setup\n\nInstall it.\n\n### Windows\n\nUse PowerShell.\n\n## Use\n\nRun it.';
    const chunks = chunkMarkdown(md, 1500);
    expect(chunks.map((c) => c.heading)).toEqual([
      'Guide',
      'Guide > Setup',
      'Guide > Setup > Windows',
      'Guide > Use',
    ]);
    expect(chunks[2]?.text).toContain('Use PowerShell.');
    expect(chunks[1]?.line).toBe(5);
  });

  it('does not split at a heading inside a code fence', () => {
    const md = '# A\n\n```md\n# not a heading\n```\n\nafter';
    const chunks = chunkMarkdown(md, 1500);
    expect(chunks).toHaveLength(1);
    expect(chunks[0]?.text).toContain('# not a heading');
  });

  it('splits a long section at blank lines, each piece under the limit, keeping the heading', () => {
    const para = (n: number) => `Paragraph ${n} ${'word '.repeat(40)}`.trim();
    const md = `# Long\n\n${[1, 2, 3, 4, 5, 6].map(para).join('\n\n')}`;
    const chunks = chunkMarkdown(md, 500);
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) {
      expect(c.heading).toBe('Long');
      expect(c.text.length).toBeLessThanOrEqual(500);
    }
    expect(chunks.map((c) => c.text).join(' ')).toContain('Paragraph 6');
  });

  it('strips closing hashes from a heading and ignores four or more hashes', () => {
    const chunks = chunkMarkdown('# Title ##  \ntext\n#### Not a heading\nmore');
    expect(chunks.map((c) => c.heading)).toEqual(['Title']);
  });

  it('stays fast on a line of many spaces (no polynomial backtracking)', () => {
    const line = `# a${' '.repeat(50_000)}b`;
    const started = performance.now();
    const chunks = chunkMarkdown(`${line}\n${'#'.repeat(2)}${' '.repeat(50_000)}`);
    expect(performance.now() - started).toBeLessThan(500);
    expect(chunks[0]?.heading.startsWith('a')).toBe(true);
  });

  it('gives nothing for an empty file', () => {
    expect(chunkMarkdown('   \n', 1500)).toEqual([]);
  });
});

describe('chunkTypeScript', () => {
  const source = [
    "import { test } from '@playwright/test';",
    '',
    '/** Logs in. */',
    'export async function login(page: unknown) {',
    '  return page;',
    '}',
    '',
    "test('user can log in', async () => {",
    '  await login({});',
    '});',
  ].join('\n');

  it('names chunks by symbol and by test title, keeps leading comments, skips imports', () => {
    const chunks = chunkTypeScript(source, 'tests/login.spec.ts', 40);
    const headings = chunks.map((c) => c.heading);
    expect(headings).toContain('login');
    expect(headings.some((h) => h.includes('user can log in'))).toBe(true);
    expect(chunks.find((c) => c.heading === 'login')?.text).toContain('/** Logs in. */');
    expect(chunks.every((c) => !c.text.startsWith('import'))).toBe(true);
  });

  it('merges small neighbours when they fit the limit', () => {
    const chunks = chunkTypeScript(source, 'tests/login.spec.ts', 1500);
    expect(chunks).toHaveLength(1);
  });

  it('splits a large class by member', () => {
    const body = Array.from(
      { length: 6 },
      (_, i) => `  method${i}() {\n    return '${'x'.repeat(80)}';\n  }`,
    ).join('\n');
    const cls = `export class LoginPage {\n${body}\n}`;
    const chunks = chunkTypeScript(cls, 'src/pages/login.ts', 300);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.some((c) => c.heading.startsWith('LoginPage.method'))).toBe(true);
  });
});

describe('chunkJsonl', () => {
  it('gives one chunk per record, named by name or id, and skips broken lines', () => {
    const chunks = chunkJsonl('{"name":"Order","x":1}\nnot json\n\n{"id":7}');
    expect(chunks.map((c) => c.heading)).toEqual(['Order', '7']);
    expect(chunks.map((c) => c.line)).toEqual([1, 4]);
  });
});

describe('chunkDocument', () => {
  const doc: SourceDocument = {
    path: 'docs/a.md',
    source: 'docs',
    kind: 'markdown',
    text: '# A\n\nOne.\n\n## B\n\nTwo.',
    trust: 'trusted',
  };

  it('gives ids by position and a hash that covers path, heading and text', () => {
    const chunks = chunkDocument(doc);
    expect(chunks.map((c) => c.id)).toEqual(['docs/a.md#0', 'docs/a.md#1']);
    const moved = chunkDocument({ ...doc, path: 'docs/b.md' });
    expect(moved[0]?.hash).not.toBe(chunks[0]?.hash);
    expect(chunkDocument(doc)[0]?.hash).toBe(chunks[0]?.hash);
  });

  it("carries the document's kind and date onto every chunk, and no date when it has none", () => {
    expect(chunkDocument({ ...doc, date: '2026-12-17' })).toMatchObject([
      { kind: 'markdown', date: '2026-12-17' },
      { kind: 'markdown', date: '2026-12-17' },
    ]);
    expect(chunkDocument(doc)[0]).not.toHaveProperty('date');
  });

  it('keeps a record whole and drops an empty one', () => {
    expect(chunkDocument({ ...doc, kind: 'record', text: '  hello  ' })).toMatchObject([
      { text: 'hello', heading: '' },
    ]);
    expect(chunkDocument({ ...doc, kind: 'record', text: ' ' })).toEqual([]);
  });

  it('puts path and heading before the text the embedder sees', () => {
    expect(embeddingText({ path: 'p', heading: 'h', text: 't' })).toBe('p\nh\n\nt');
  });
});
