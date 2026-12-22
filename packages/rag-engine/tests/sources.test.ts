// Unit tests for the document sources: the file allow-list, folders and record sources.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  decisionDocuments,
  fileDate,
  firstErrorLine,
  interviewDocuments,
  isIndexable,
  listSourceFiles,
  readDecisionDocuments,
  readFileDocuments,
  runFailureDocuments,
  sourceFor,
} from '@aiqa/rag-engine';
import type { StoredRun } from '@aiqa/reporting-engine';

describe('file sources (allow-list)', () => {
  it('never indexes secrets, dependencies or generated output', () => {
    for (const p of [
      '.env',
      '.env.local',
      'node_modules/x/README.md',
      'docs/.aiqa/x.md',
      'reports/a.md',
      'keys/server.pem',
      'packages/x/dist/a.md',
      // The folder and file guide the docs build generates.
      'docs/learning/repo-guide/packages-cli.md',
    ]) {
      expect(isIndexable(p), p).toBe(false);
    }
    expect(isIndexable('docs/faq.md')).toBe(true);
  });

  it('gives a file to the first source that matches', () => {
    expect(sourceFor('docs/adr/0006-run-store.md')?.name).toBe('adr');
    expect(sourceFor('docs/learning/01-intro.md')?.name).toBe('learning');
    expect(sourceFor('docs/faq.md')?.name).toBe('docs');
    // Level 0 teaches general basics, not this repository: kept out of the default index.
    expect(sourceFor('docs/learning/level-0/01-software-and-testing.md')).toBeUndefined();
    expect(sourceFor('docs/learning/courses/playwright/01-locators-actions-assertions.md')).toBeUndefined();
    expect(sourceFor('packages/cli/README.md')?.name).toBe('readme');
    expect(sourceFor('packages/playwright-framework/src/pages/login-page.ts')?.name).toBe('code');
    expect(sourceFor('packages/playwright-framework/tests/ui/login.spec.ts')?.name).toBe('code');
    expect(sourceFor('packages/ai-engine/src/client.ts')).toBeUndefined();
    expect(sourceFor('docs/notes.txt')).toBeUndefined();
  });

  describe('on a folder', () => {
    let root = '';
    afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

    it('lists only allowed files and reads them as trusted documents', async () => {
      root = fs.mkdtempSync(path.join(os.tmpdir(), 'rag-src-'));
      const write = (rel: string, text: string) => {
        fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
        fs.writeFileSync(path.join(root, rel), text);
      };
      write('README.md', '# Repo');
      write('docs/faq.md', '# FAQ');
      write('docs/.env', 'SECRET=1');
      write('docs/node_modules/x.md', '# no');
      write('packages/ai-engine/src/client.ts', 'export {}');
      expect(listSourceFiles(root)).toEqual(['README.md', 'docs/faq.md']);
      const docs = await readFileDocuments(root);
      expect(docs).toMatchObject([
        { path: 'README.md', source: 'readme', kind: 'markdown', trust: 'trusted' },
        { path: 'docs/faq.md', source: 'docs', text: '# FAQ' },
      ]);
    });

    it('dates each file by the day it last changed on disk, which a date filter uses', async () => {
      root = fs.mkdtempSync(path.join(os.tmpdir(), 'rag-src-'));
      const file = path.join(root, 'README.md');
      fs.writeFileSync(file, '# Repo');
      fs.utimesSync(file, new Date('2026-11-30T12:00:00Z'), new Date('2026-11-30T12:00:00Z'));
      expect(fileDate(file)).toBe('2026-11-30');
      expect((await readFileDocuments(root))[0]?.date).toBe('2026-11-30');
    });
  });
});

describe('record sources', () => {
  it('turns interview questions into trusted records', () => {
    const docs = interviewDocuments([
      {
        id: 'playwright-1',
        topic: 'playwright',
        level: 'junior',
        question: 'Why auto-wait?',
        outline: ['no sleeps'],
        files: ['a.ts'],
      } as never,
    ]);
    expect(docs[0]).toMatchObject({
      path: 'interview:playwright-1',
      source: 'interview',
      kind: 'record',
      trust: 'trusted',
    });
    expect(docs[0]?.text).toContain('- no sleeps');
    expect(docs[0]?.text).toContain('Files: a.ts');
  });

  it('reads the first line of an error without colour codes', () => {
    expect(firstErrorLine('\u001b[31m\n  Timeout 5000ms exceeded\u001b[39m\nstack')).toBe(
      'Timeout 5000ms exceeded',
    );
  });

  const run = (id: string, startedAt: string, errorMessage: string): StoredRun => ({
    run: { id, suite: 'ui', startedAt, finishedAt: startedAt, environment: 'local' },
    results: [
      {
        runId: id,
        testId: 't1',
        retry: 0,
        title: 'logs in',
        file: 'ui/login.spec.ts',
        project: 'chromium',
        status: 'failed',
        durationMs: 1,
        errorMessage,
      },
      {
        runId: id,
        testId: 't2',
        retry: 0,
        title: 'passes',
        file: 'ui/ok.spec.ts',
        project: 'chromium',
        status: 'passed',
        durationMs: 1,
      },
    ],
  });

  it('keeps one untrusted document per distinct failure, counting repeats, with an order-free path', () => {
    const runs = [
      run('a', '2026-12-01', 'Timeout\nx'),
      run('b', '2026-12-02', 'Timeout\ny'),
      run('c', '2026-12-03', 'Other error'),
    ];
    const docs = runFailureDocuments(runs);
    expect(docs).toHaveLength(2);
    expect(docs.every((d) => d.trust === 'untrusted' && d.source === 'run-history')).toBe(true);
    expect(docs.find((d) => d.text.includes('Timeout'))?.text).toContain('Seen 2 times');
    // Dated by the newest run it was seen in, so "failures since Monday" finds a repeat that is old.
    expect(docs.find((d) => d.text.includes('Timeout'))?.date).toBe('2026-12-02');
    expect(
      runFailureDocuments([...runs].reverse())
        .map((d) => d.path)
        .sort((a, b) => a.localeCompare(b)),
    ).toEqual(docs.map((d) => d.path).sort((a, b) => a.localeCompare(b)));
  });

  it('reads valid decision lines as untrusted records and skips the rest', () => {
    const jsonl = [
      JSON.stringify({
        kind: 'triage',
        at: '2026-12-01T00:00:00Z',
        testId: 't1',
        title: 'login',
        signature: 'Timeout',
        label: 'flaky',
        agentLabel: 'product-bug',
        note: 'retry fixed it',
      }),
      'not json',
      JSON.stringify({ kind: 'other' }),
      JSON.stringify({
        kind: 'heal',
        at: '2026-12-02T00:00:00Z',
        locatorKey: 'login.submit',
        failedSelector: '#go',
        suggestion: 'getByRole',
        verdict: 'approved',
      }),
    ].join('\n');
    const docs = decisionDocuments(jsonl);
    expect(docs.map((d) => d.path)).toEqual(['decision:triage:1', 'decision:heal:4']);
    expect(docs[0]?.text).toContain('the agent had said product-bug');
    expect(docs[0]?.text).toContain('Note: retry fixed it');
    expect(docs.every((d) => d.trust === 'untrusted')).toBe(true);
    expect(docs.map((d) => d.date)).toEqual(['2026-12-01', '2026-12-02']);
  });

  it('gives no decisions when the log does not exist', () => {
    expect(readDecisionDocuments(path.join(os.tmpdir(), 'no-such-dir-rag', 'decisions.jsonl'))).toEqual([]);
  });
});
