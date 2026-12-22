// Unit tests for aiqa rag index: the report of what changed, what was embedded and how long it
// took.
import { describe, expect, it } from 'vitest';
import {
  formatAnswerEval,
  formatAsk,
  formatHits,
  formatIndexReport,
  formatIndexStatus,
  formatRetrievalEval,
} from '../src/commands/rag';
import type {
  AnswerReport,
  Chunk,
  EvalReport,
  IndexReport,
  IndexStatus,
  SearchResult,
} from '@aiqa/rag-engine';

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

const chunk = (over: Partial<Chunk> = {}): Chunk => ({
  id: 'docs/a.md#0',
  path: 'docs/a.md',
  source: 'docs',
  heading: 'A',
  text: 'Alpha text.',
  hash: 'h',
  trust: 'trusted',
  line: 3,
  ...over,
});

describe('aiqa rag search', () => {
  it('lists hits with where they are, a short preview and an untrusted flag', () => {
    const result: SearchResult = {
      mode: 'hybrid',
      hits: [
        { chunk: chunk({ text: `${'word '.repeat(40)}end` }), score: 0.03 },
        {
          chunk: chunk({ path: 'reports/x.md', heading: '', line: undefined, trust: 'untrusted' }),
          score: 0.02,
        },
      ],
    };
    const text = formatHits(result);
    expect(text).toContain('2 result(s), by keyword and vector search:');
    expect(text).toContain('1. docs/a.md:3 (A)');
    expect(text).toContain('…');
    expect(text).toContain('2. reports/x.md [untrusted]');
  });

  it('says why it fell back to keywords, and when nothing matched', () => {
    expect(
      formatHits({
        mode: 'keyword',
        note: 'the index is keyword-only',
        hits: [{ chunk: chunk(), score: 1 }],
      }),
    ).toContain('by keyword search (the index is keyword-only)');
    expect(formatHits({ mode: 'keyword', note: 'there is no index yet', hits: [] })).toBe(
      'Nothing found (there is no index yet).',
    );
  });
});

describe('aiqa rag ask', () => {
  const search: SearchResult = { mode: 'hybrid', hits: [] };
  const sources = [{ n: 1, path: 'docs/a.md', heading: 'A', line: 3, trust: 'trusted' as const }];

  it('shows the answer with its sources', () => {
    const text = formatAsk({ kind: 'answer', answer: 'It is local [1].', sources, search });
    expect(text).toBe('It is local [1].\n\nSources:\n  [1] docs/a.md:3 (A)');
  });

  it('shows sources instead of an answer that did not hold up, with the reason', () => {
    expect(
      formatAsk({ kind: 'sources-only', reason: 'the answer cited no source', sources, search }),
    ).toContain('No answer shown: the answer cited no source. The sources to read:');
    expect(formatAsk({ kind: 'not-in-docs', sources, search })).toContain('The closest sources were:');
    expect(formatAsk({ kind: 'not-in-docs', sources: [], search })).toBe(
      'The documents do not say: nothing in the index matched.',
    );
    expect(
      formatAsk({ kind: 'not-in-docs', reason: 'the closest passage is only 0.21 similar', sources, search }),
    ).toContain(
      'The documents do not say (the closest passage is only 0.21 similar). The closest sources were:',
    );
  });
});

describe('aiqa rag eval --answers', () => {
  const answers: AnswerReport = {
    answerable: 40,
    unanswerable: 8,
    answered: 0.9,
    citedExpected: 0.861,
    declined: 0.75,
    faithfulness: 4.2,
    similarity: { answerable: 0.71, unanswerable: 0.24 },
    skipped: 0,
    scores: [
      {
        id: 'weekly-job',
        answerable: true,
        outcome: 'sources-only',
        reason: 'the answer cited no source',
        correct: false,
      },
      { id: 'payroll', answerable: false, outcome: 'answer', correct: false },
      { id: 'ok', answerable: true, outcome: 'answer', correct: true },
    ],
  };

  it('gives the answered, cited, declined and faithfulness figures and lists what went wrong', () => {
    const text = formatAnswerEval(answers);
    expect(text).toContain(
      '90 % of 40 answerable questions answered with valid citations; 86.1 % of those cite an expected file.',
    );
    expect(text).toContain('Declined 75 % of 8 questions the docs do not cover.');
    expect(text).toContain('Faithfulness (judge, 1 to 5): 4.2');
    expect(formatAnswerEval({ ...answers, relevance: 4.5 })).toContain(
      'Answer relevance (judge, 1 to 5): 4.5',
    );
    expect(text).not.toContain('Answer relevance');
    expect(text).toContain('answerable 0.71, not covered 0.24');
    expect(text).toContain('weekly-job: no answer (the answer cited no source)');
    expect(text).toContain('payroll: answered a question the docs do not cover');
    expect(text).not.toContain('  ok:');
  });

  it('leaves out the judge line and shows n/a without similarity', () => {
    const text = formatAnswerEval({ ...answers, faithfulness: undefined, similarity: {}, scores: [] });
    expect(text).not.toContain('Faithfulness');
    expect(text).toContain('answerable n/a, not covered n/a');
    expect(text).not.toContain('Wrong:');
    expect(text).not.toContain('time ran out');
  });

  it('says how many questions were left unasked when the time ran out', () => {
    expect(formatAnswerEval({ ...answers, skipped: 5 })).toContain(
      'The time ran out (--budget) with 5 questions still to ask; the figures cover the ones it asked.',
    );
  });
});

describe('aiqa rag eval', () => {
  it('gives recall, MRR, each kind and the misses', () => {
    const report: EvalReport = {
      k: 5,
      questions: 4,
      recall: 0.75,
      mrr: 0.6,
      precision: 0.25,
      contextRecall: 0.625,
      byKind: { semantic: { questions: 2, recall: 0.5 }, keyword: { questions: 2, recall: 1 } },
      misses: [
        { id: 'q4', kind: 'semantic', top: ['a.md', 'b.md', 'c.md', 'd.md'], precision: 0, contextRecall: 0 },
      ],
      scores: [],
    };
    const text = formatRetrievalEval(report, 'keyword only');
    expect(text.split('\n')).toEqual([
      'Retrieval eval, keyword only: recall@5 75 % (3 of 4), MRR 0.6',
      '  context precision 25 %, context recall 62.5 %',
      '  keyword: 100 % of 2',
      '  semantic: 50 % of 2',
      'Missed:',
      '  q4: got a.md, b.md, c.md',
    ]);
  });
});
