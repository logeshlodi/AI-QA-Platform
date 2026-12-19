// The RAG eval's gate (Phase 11, A5): which earlier run a night is compared with, what counts as a
// drop, and how the verdict reads.
import { describe, expect, it } from 'vitest';
import { compareRagRuns, formatGate, RAG_GATE_MEASURES, type GateRun } from '@aiqa/rag-engine';

const retrieval = { recall: 0.85, mrr: 0.6, precision: 0.3, context_recall: 0.8 };
const answers = { answered: 0.9, cited_expected: 0.8, declined: 1, faithfulness: 4.2, relevance: 4.5 };

const run = (over: Partial<GateRun> = {}): GateRun => ({
  environment: 'all-minilm, judged by qwen3:8b',
  passed: true,
  retrieval: { metrics: retrieval },
  answers: { metrics: answers, asked: 12, skipped: 0 },
  ...over,
});

describe('the RAG gate', () => {
  it('makes the first run in a setup the baseline', () => {
    const result = compareRagRuns(run(), []);
    expect(result.drops).toEqual([]);
    expect(result.notes[0]).toContain('this run is the baseline');
  });

  it('holds retrieval when one question slipped a rank as the indexed files changed (build 26)', () => {
    const before = run({ retrieval: { metrics: { ...retrieval, mrr: 0.745, recall: 0.95 } } });
    const now = run({ retrieval: { metrics: { ...retrieval, mrr: 0.739, recall: 0.95 } } });
    expect(compareRagRuns(now, [before]).drops).toEqual([]);
  });

  it('holds every measure when nothing fell beyond its tolerance', () => {
    const now = run({
      answers: { metrics: { ...answers, answered: 0.82, faithfulness: 3.8 }, asked: 12, skipped: 0 },
    });
    const result = compareRagRuns(now, [run()]);
    expect(result.drops).toEqual([]);
    expect(result.held).toHaveLength(RAG_GATE_MEASURES.length);
  });

  it('reports a retrieval measure that fell, and an answer measure that fell further than noise', () => {
    const now = run({
      retrieval: { metrics: { ...retrieval, recall: 0.825 } },
      answers: { metrics: { ...answers, relevance: 3.5 }, asked: 12, skipped: 0 },
    });
    const drops = compareRagRuns(now, [run()]).drops;
    expect(drops.map((d) => [d.measure.key, d.before, d.now])).toEqual([
      ['recall', 0.85, 0.825],
      ['relevance', 4.5, 3.5],
    ]);
  });

  it('compares with the latest passing run in the same setup only', () => {
    const failed = run({ passed: false, retrieval: { metrics: { ...retrieval, recall: 0.5 } } });
    const otherModel = run({ environment: 'none', retrieval: { metrics: { ...retrieval, recall: 0.99 } } });
    const result = compareRagRuns(run(), [run(), failed, otherModel]);
    expect(result.drops).toEqual([]);
  });

  it('compares answers only with a run that asked the same questions, all of them', () => {
    const weekly = run({ answers: { metrics: { ...answers, answered: 0.5 }, asked: 48, skipped: 0 } });
    expect(compareRagRuns(run(), [weekly]).drops).toEqual([]);
    expect(compareRagRuns(run(), [weekly]).notes).toContain(
      'answers not compared: no earlier passing run asked the same questions',
    );
    const cut = run({ answers: { metrics: { ...answers, answered: 0.1 }, asked: 12, skipped: 3 } });
    expect(compareRagRuns(cut, [run()]).notes).toContain(
      'answers not compared: this run ran out of time before asking every question',
    );
    expect(compareRagRuns(cut, [run()]).drops).toEqual([]);
  });

  it('says each drop in the what, rule, consequence, fix form', () => {
    const now = run({ retrieval: { metrics: { ...retrieval, mrr: 0.5 } } });
    const text = formatGate(compareRagRuns(now, [run()]));
    expect(text).toContain('Gate: MRR fell from 0.6 to 0.5 breaks "no measure in rag:eval drops"');
    expect(text).toContain('a run with --record and without --gate sets a new baseline on purpose');
  });
});
