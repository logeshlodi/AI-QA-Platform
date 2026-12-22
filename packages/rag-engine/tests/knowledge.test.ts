// Unit tests for the knowledge sources: which are named, reading them and collecting documents.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  chunkDocument,
  collectDocuments,
  knowledgeSourcesFrom,
  readKnowledgeDocuments,
  type SkippedFile,
} from '../src';

function knowledgeDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rag-knowledge-'));
  const write = (rel: string, text: string) => {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), text);
  };
  write(
    'jira/SHOP-12.json',
    JSON.stringify({
      source: 'jira',
      id: 'SHOP-12',
      title: 'SHOP-12 Cart badge shows the number of items',
      url: 'https://your-domain.atlassian.net/browse/SHOP-12',
      updated: '2026-12-08T14:05:00.000+0000',
      format: 'markdown',
      body: 'Type: Story · Status: To Do\n\nThe badge counts the items in the cart.',
    }),
  );
  write('jira/.state.json', JSON.stringify({ syncedAt: '2026-12-18T10:00:00.000Z' }));
  write('jira/broken.json', '{ not json');
  write(
    'confluence/98765.json',
    JSON.stringify({
      source: 'confluence',
      id: '98765',
      title: 'Checkout test strategy',
      url: 'https://your-domain.atlassian.net/wiki/spaces/ENG/pages/98765',
      updated: '2026-12-01T10:00:00.000Z',
      version: 3,
      format: 'html',
      body: '<h2>Scope</h2><p>Every checkout step has an end-to-end test.</p><ul><li>Guest checkout</li></ul>',
    }),
  );
  write('wiki/Home.md', '# Home\n\nHow we test the shop.\n');
  write('wiki/guides/Flaky-tests.md', '# Flaky tests\n\nQuarantine first.\n');
  write('wiki/.git/HEAD', 'ref: refs/heads/master\n');
  write('wiki/logo.png', 'not text');
  return dir;
}

describe('knowledgeSourcesFrom', () => {
  it('reads a comma list and refuses an unknown name', () => {
    expect(knowledgeSourcesFrom('')).toEqual([]);
    expect(knowledgeSourcesFrom(undefined)).toEqual([]);
    expect(knowledgeSourcesFrom(' Jira, wiki ,jira')).toEqual(['jira', 'wiki']);
    expect(() => knowledgeSourcesFrom('jira,slack')).toThrow(/slack.*jira, confluence, wiki/);
  });
});

describe('readKnowledgeDocuments', () => {
  it('reads each named source as untrusted Markdown with its link and date', () => {
    const dir = knowledgeDir();
    const skipped: SkippedFile[] = [];
    const docs = readKnowledgeDocuments(dir, ['jira', 'confluence', 'wiki'], (s) => skipped.push(s));
    expect(docs.map((d) => d.path)).toEqual([
      'jira:SHOP-12',
      'confluence:98765',
      'wiki:Home.md',
      'wiki:guides/Flaky-tests.md',
    ]);
    expect(docs.every((d) => d.trust === 'untrusted' && d.kind === 'markdown')).toBe(true);
    const jira = docs[0]!;
    expect(jira).toMatchObject({ source: 'jira', date: '2026-12-08' });
    expect(jira.text).toMatch(/^# SHOP-12 Cart badge/);
    expect(jira.text).toContain('Source: https://your-domain.atlassian.net/browse/SHOP-12');
    // Confluence's storage format becomes Markdown, so the chunker splits it on its headings.
    const page = docs[1]!;
    expect(page.text).toContain('## Scope');
    expect(page.text).toContain('Guest checkout');
    expect(page.text).not.toContain('<p>');
    expect(chunkDocument(page)[0]?.source).toBe('confluence');
    expect(skipped).toEqual([{ path: 'jira/broken.json', reason: expect.stringMatching(/rag sync/) }]);
  });

  it('reads only the sources it is given, and nothing that was never synced', () => {
    const dir = knowledgeDir();
    expect(readKnowledgeDocuments(dir, ['wiki']).map((d) => d.source)).toEqual(['wiki', 'wiki']);
    expect(readKnowledgeDocuments(path.join(dir, 'missing'), ['jira', 'confluence', 'wiki'])).toEqual([]);
  });
});

describe('collectDocuments', () => {
  it('leaves tracker knowledge out unless it is named', async () => {
    const dir = knowledgeDir();
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rag-root-'));
    const base = { root, runHistory: false, decisions: false, knowledgeDir: dir };
    const without = await collectDocuments(base);
    expect(without.some((d) => ['jira', 'confluence', 'wiki'].includes(d.source))).toBe(false);
    const withJira = await collectDocuments({ ...base, knowledge: ['jira'] });
    expect(withJira.length - without.length).toBe(1);
    expect(withJira.find((d) => d.source === 'jira')?.path).toBe('jira:SHOP-12');
  });
});
