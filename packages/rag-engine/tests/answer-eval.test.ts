// Unit tests for the answer eval: the low-score guard, medians, running it and sampling questions.
import { describe, expect, it } from 'vitest';
import type { CompletionRequest, LlmProvider } from '@aiqa/ai-engine';
import {
  ask,
  FakeEmbedder,
  indexDocuments,
  MemoryVectorStore,
  median,
  NEGATIVE_FILE,
  NoEmbedder,
  parseNegatives,
  sampleEvalQuestions,
  readGolden,
  readNegatives,
  runAnswerEval,
  search,
} from '@aiqa/rag-engine';
import type { AskOutcome, GoldenQuestion, SearchResult, SourceDocument } from '@aiqa/rag-engine';
import fs from 'node:fs';

class FakeLlm implements LlmProvider {
  readonly name = 'fake';
  calls = 0;
  prompts: string[] = [];
  constructor(private readonly reply: string) {}
  isAvailable = async () => true;
  complete = async (request: CompletionRequest) => {
    this.prompts.push(request.prompt);
    this.calls++;
    return this.reply;
  };
}

const documents: SourceDocument[] = [
  {
    path: 'docs/heal.md',
    source: 'docs',
    kind: 'markdown',
    trust: 'trusted',
    text: '# Healing\n\nHealing proposes a locator and never rewrites source files.',
  },
  {
    path: 'docs/flaky.md',
    source: 'docs',
    kind: 'markdown',
    trust: 'trusted',
    text: '# Flaky tests\n\nA flaky test passes and fails on the same code.',
  },
];

async function store() {
  const s = new MemoryVectorStore();
  await indexDocuments({ store: s, embedder: new FakeEmbedder(), documents });
  return s;
}

describe('the low-score guard', () => {
  const query = 'Does healing rewrite source files?';
  const reply = 'No, it never rewrites source files [1].';

  it('reports the best similarity in hybrid mode and none in keyword mode', async () => {
    const s = await store();
    const hybrid = await search({ store: s, embedder: new FakeEmbedder(), query });
    expect(hybrid.mode).toBe('hybrid');
    expect(typeof hybrid.topSimilarity).toBe('number');
    const keyword = await search({ store: s, embedder: new NoEmbedder(), query });
    expect(keyword.topSimilarity).toBeUndefined();
  });

  it('says not in the docs, without asking the model, when the best match is under the floor', async () => {
    const llm = new FakeLlm(reply);
    const outcome = await ask({
      store: await store(),
      embedder: new FakeEmbedder(),
      llm,
      query,
      minSimilarity: 1.1,
    });
    expect(outcome).toMatchObject({
      kind: 'not-in-docs',
      reason: expect.stringContaining('the floor is 1.1'),
    });
    expect(outcome.sources.length).toBeGreaterThan(0);
    expect(llm.calls).toBe(0);
  });

  it('asks the model when the best match clears the floor, and ignores the floor without vectors', async () => {
    const above = await ask({
      store: await store(),
      embedder: new FakeEmbedder(),
      llm: new FakeLlm(reply),
      query,
      minSimilarity: 0,
    });
    expect(above.kind).toBe('answer');
    const keyword = await ask({
      store: await store(),
      embedder: new NoEmbedder(),
      llm: new FakeLlm(reply),
      query,
      minSimilarity: 1.1,
    });
    expect(keyword.kind).toBe('answer');
  });

  it('gives a reason when nothing matched at all', async () => {
    const empty = await ask({
      store: new MemoryVectorStore(),
      embedder: new FakeEmbedder(),
      llm: new FakeLlm(reply),
      query,
    });
    expect(empty).toMatchObject({ kind: 'not-in-docs', reason: 'nothing in the index matched' });
  });
});

describe('median', () => {
  it('takes the middle value, or the mean of the two middle ones', () => {
    expect(median([])).toBeUndefined();
    expect(median([0.5, 0.1, 0.9])).toBe(0.5);
    expect(median([0.4, 0.2, 0.6, 0.8])).toBe(0.5);
  });
});

describe('runAnswerEval', () => {
  const search = (topSimilarity?: number): SearchResult =>
    ({
      hits: [],
      mode: topSimilarity === undefined ? 'keyword' : 'hybrid',
      ...(topSimilarity === undefined ? {} : { topSimilarity }),
    }) as unknown as SearchResult;
  const golden: GoldenQuestion[] = [
    { id: 'a', question: 'Does healing rewrite source?', expect: ['docs/heal.md'], kind: 'keyword' },
    { id: 'b', question: 'What is a flaky test?', expect: ['docs/flaky.md'], kind: 'keyword' },
    { id: 'c', question: 'Where are runs kept?', expect: ['docs/store.md'], kind: 'keyword' },
  ] as GoldenQuestion[];
  const negatives = [
    { id: 'n1', question: 'Who won the world cup?' },
    { id: 'n2', question: 'What is the payroll date?' },
  ];
  const outcomes: Record<string, AskOutcome> = {
    'Does healing rewrite source?': {
      kind: 'answer',
      answer: 'No [1].',
      sources: [{ n: 1, path: 'docs/heal.md', heading: 'Healing', trust: 'trusted' }],
      search: search(0.8),
    },
    'What is a flaky test?': {
      kind: 'answer',
      answer: 'It flips [2].',
      sources: [
        { n: 1, path: 'docs/flaky.md', heading: '', trust: 'trusted' },
        { n: 2, path: 'docs/other.md', heading: '', trust: 'trusted' },
      ],
      search: search(0.6),
    },
    'Where are runs kept?': {
      kind: 'sources-only',
      reason: 'the answer cited no source',
      sources: [],
      search: search(0.7),
    },
    'Who won the world cup?': { kind: 'not-in-docs', reason: 'low', sources: [], search: search(0.1) },
    'What is the payroll date?': {
      kind: 'sources-only',
      reason: 'the model failed: x',
      sources: [],
      search: search(0.3),
    },
  };

  it('scores answers, citations, declines and similarity per group', async () => {
    const progress: number[] = [];
    const report = await runAnswerEval({
      golden,
      negatives,
      ask: async (q) => outcomes[q] as AskOutcome,
      judge: async (q) => (q.startsWith('Does') ? 5 : 3),
      onProgress: (done) => progress.push(done),
    });
    expect(report).toMatchObject({
      answerable: 3,
      unanswerable: 2,
      answered: 0.667,
      citedExpected: 0.5,
      declined: 0.5,
      faithfulness: 4,
      similarity: { answerable: 0.7, unanswerable: 0.2 },
    });
    expect(progress).toEqual([1, 2, 3, 4, 5]);
    expect(report.scores.find((s) => s.id === 'c')).toMatchObject({
      correct: false,
      reason: 'the answer cited no source',
    });
    expect(report.scores.find((s) => s.id === 'n2')?.correct).toBe(false);
  });

  it('keeps answer relevance when the judge gives it, and faithfulness from a bare number', async () => {
    const report = await runAnswerEval({
      golden,
      negatives: [],
      ask: async (q) => outcomes[q] as AskOutcome,
      judge: async (q) => (q.startsWith('Does') ? { faithfulness: 5, relevance: 4 } : 3),
    });
    expect(report).toMatchObject({ faithfulness: 4, relevance: 4 });
    expect(report.scores.filter((s) => s.relevance !== undefined)).toHaveLength(1);
  });

  it('leaves faithfulness and similarity out when there is nothing to report', async () => {
    const report = await runAnswerEval({
      golden: [],
      negatives: [],
      ask: async () => outcomes['Who won the world cup?'] as AskOutcome,
    });
    expect(report.faithfulness).toBeUndefined();
    expect(report.similarity).toEqual({});
    expect(report.answered).toBe(0);
    expect(report.skipped).toBe(0);
  });

  it('stops asking once the time is up, and scores what it asked', async () => {
    let clock = 0;
    const report = await runAnswerEval({
      golden,
      negatives,
      ask: async (q) => {
        clock += 10;
        return outcomes[q] as AskOutcome;
      },
      stopAt: 20,
      now: () => clock,
    });
    expect(report.scores.map((s) => s.id)).toEqual(['a', 'b']);
    expect(report).toMatchObject({ answerable: 2, unanswerable: 0, answered: 1, skipped: 3 });
  });
});

describe('sampleEvalQuestions', () => {
  const golden = Array.from({ length: 40 }, (_, i) => `g${i}`);
  const negatives = Array.from({ length: 8 }, (_, i) => `n${i}`);

  it('keeps every question when the cap is not below the total', () => {
    expect(sampleEvalQuestions(golden, negatives, 48)).toEqual({ golden, negatives });
  });

  it('spreads the cap over both sets, the same way every time', () => {
    const pick = sampleEvalQuestions(golden, negatives, 12);
    expect(pick.golden).toEqual(['g0', 'g4', 'g8', 'g12', 'g16', 'g20', 'g24', 'g28', 'g32', 'g36']);
    expect(pick.negatives).toEqual(['n0', 'n4']);
    expect(sampleEvalQuestions(golden, negatives, 12)).toEqual(pick);
  });

  it('always keeps one not-in-the-docs question, so declining is still measured', () => {
    expect(sampleEvalQuestions(golden, negatives, 3).negatives).toEqual(['n0']);
    expect(sampleEvalQuestions(golden, [], 3)).toEqual({ golden: ['g0', 'g13', 'g26'], negatives: [] });
  });
});

describe('the not-in-the-docs questions', () => {
  it('rejects a broken line with its number', () => {
    expect(() =>
      parseNegatives('{"id":"x","question":"long enough question"}\n{"id":"","question":"q"}'),
    ).toThrow('line 2');
  });

  it('are valid, unique, and do not reuse a golden id', () => {
    const negatives = readNegatives();
    expect(negatives.length).toBeGreaterThanOrEqual(8);
    const ids = negatives.map((n) => n.id);
    expect(new Set(ids).size).toBe(ids.length);
    const golden = new Set(readGolden().map((g) => g.id));
    expect(ids.filter((id) => golden.has(id))).toEqual([]);
    expect(fs.existsSync(NEGATIVE_FILE)).toBe(true);
  });
});
