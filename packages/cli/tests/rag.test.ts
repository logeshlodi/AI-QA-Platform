import { describe, expect, it } from 'vitest';
import { formatIndexReport, formatIndexStatus } from '../src/commands/rag';
import type { IndexReport, IndexStatus } from '@aiqa/rag-engine';

const report: IndexReport = {
  model: 'nomic-embed-text',
  rebuilt: false,
  documents: { added: 2, changed: 1, removed: 0, unchanged: 40 },
  chunks: { total: 900, embedded: 12, reused: 3 },
  seconds: 4.2,
};

describe('aiqa rag index', () => {
  it('says what changed, what was embedded and how long it took', () => {
    const text = formatIndexReport(report, 'nomic-embed-text on Ollama', '.aiqa/rag/index.db');
    expect(text).toContain('Indexed into .aiqa/rag/index.db with nomic-embed-text on Ollama.');
    expect(text).toContain('2 new, 1 changed, 0 removed, 40 unchanged');
    expect(text).toContain('12 embedded, 3 vectors reused');
    expect(text).toContain('took 4.2 s');
  });

  it('says plainly when the index is keyword-only, and when it was rebuilt', () => {
    const text = formatIndexReport({ ...report, model: 'none', rebuilt: true }, 'keyword-only', 'x');
    expect(text).toContain('(rebuilt)');
    expect(text).toContain('keyword search only');
  });
});

describe('aiqa rag status', () => {
  const base: IndexStatus = {
    location: '.aiqa/rag/index.db',
    model: 'nomic-embed-text',
    dims: 768,
    chunkSize: 1500,
    builtAt: '2026-12-12T10:00:00.000Z',
    counts: { documents: 1, chunks: 2, vectors: 2 },
    stale: { added: [], changed: [], removed: [] },
    upToDate: true,
  };

  it('tells how to build a missing index', () => {
    expect(formatIndexStatus({ ...base, model: undefined, upToDate: false })).toMatch(/pnpm aiqa rag index/);
  });

  it('shows the model and counts, and says up to date', () => {
    const text = formatIndexStatus(base);
    expect(text).toContain('nomic-embed-text, 768 dimensions');
    expect(text).toContain('1 document, 2 chunks, 2 vectors');
    expect(text).toContain('Up to date.');
  });

  it('lists stale documents, at most ten per group', () => {
    const added = Array.from({ length: 12 }, (_, i) => `docs/n${i}.md`);
    const text = formatIndexStatus({
      ...base,
      upToDate: false,
      stale: { added, changed: ['docs/a.md'], removed: [] },
    });
    expect(text).toContain('not indexed yet (12):');
    expect(text).toContain('… and 2 more');
    expect(text).toContain('changed since (1):');
    expect(text).not.toContain('deleted, still indexed');
  });
});
