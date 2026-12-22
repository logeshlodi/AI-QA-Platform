// Unit tests for the model judge and the quality evals it scores against a rubric.
import { describe, expect, it } from 'vitest';
import {
  chooseJudge,
  collectScores,
  formatQuality,
  judge,
  judgeIsDiscriminating,
  judgePrompt,
  MemoryRunLog,
  QUALITY_EVALS,
  runQualityEval,
  type Criterion,
  type QualityEval,
} from '../src';
import { scriptedModel } from './mock';

const rubric: Criterion[] = [
  { id: 'verdict-first', question: 'Does it open with a verdict?' },
  { id: 'concise', question: 'Is it short?' },
];
const mock = (turns: Parameters<typeof scriptedModel>[0]) => ({
  model: scriptedModel(turns).model,
  label: 'mock',
});
const scores = (a: number, b: number) => ({
  answer: {
    scores: [
      { criterion: 'verdict-first', score: a, reason: 'r' },
      { criterion: 'concise', score: b, reason: 'r' },
    ],
  },
});

describe('the judge', () => {
  it('puts the task, the output and every criterion in its prompt, as data', () => {
    const prompt = judgePrompt('Summarise the run.', 'All green.', rubric);
    expect(prompt).toContain('<task>\nSummarise the run.\n</task>');
    expect(prompt).toContain('<output>\nAll green.\n</output>');
    expect(prompt).toContain('- verdict-first: Does it open with a verdict?');
    expect(prompt).toContain('- concise: Is it short?');
  });

  it('keeps one score per criterion in rubric order, and gives no mean when one is missing', () => {
    const all = collectScores(
      [
        { criterion: 'Concise', score: 2, reason: 'long' },
        { criterion: 'verdict-first', score: 5, reason: 'yes' },
      ],
      rubric,
    );
    expect(all.scores.map((s) => s.criterion)).toEqual(['verdict-first', 'concise']);
    expect(all.mean).toBe(3.5);
    const partial = collectScores([{ criterion: 'concise', score: 4, reason: 'ok' }], rubric);
    expect(partial.mean).toBeUndefined();
    expect(partial.missing).toEqual(['verdict-first']);
  });

  it('scores with a model, and never throws without one', async () => {
    const log = new MemoryRunLog();
    const scored = await judge('task', 'output', rubric, { model: mock([scores(4, 3)]), log });
    expect(scored).toMatchObject({ mean: 3.5, source: 'model' });
    expect(log.records.at(-1)).toMatchObject({ agent: 'judge', source: 'model' });
    const none = await judge('task', 'output', rubric, { model: { label: 'off' } });
    expect(none).toMatchObject({ source: 'none', reason: 'no model configured' });
    const skipped = await judge('task', 'output', rubric, {
      model: mock([{ answer: { scores: [{ criterion: 'concise', score: 5, reason: 'r' }] } }]),
    });
    expect(skipped).toMatchObject({ source: 'none', reason: 'the judge skipped criteria: verdict-first' });
  });

  it('is trusted only when it passes the good sample and fails the poor one by a clear margin', () => {
    expect(judgeIsDiscriminating(4.5, 1.5, 3.5)).toBe(true);
    expect(judgeIsDiscriminating(4.5, 4, 3.5)).toBe(false); // likes everything
    expect(judgeIsDiscriminating(3, 1.5, 3.5)).toBe(false); // fails the good sample
    expect(judgeIsDiscriminating(4, 3.4, 3.5)).toBe(false); // too close to tell apart
  });

  it('uses AGENT_JUDGE_MODEL when set, the agents model otherwise', () => {
    const base = {
      AI_ENABLED: true,
      OLLAMA_URL: 'http://127.0.0.1:11434',
      OLLAMA_MODEL: 'qwen2.5-coder:7b',
    } as const;
    expect(chooseJudge({ ...base, AGENT_PROVIDER: 'auto' }).label).toBe('ollama:qwen2.5-coder:7b');
    expect(chooseJudge({ ...base, AGENT_PROVIDER: 'auto', AGENT_JUDGE_MODEL: 'qwen3:8b' }).label).toBe(
      'ollama:qwen3:8b',
    );
  });

  it('thinks as AGENT_JUDGE_THINK says, and as AGENT_THINK when that is unset', () => {
    const base = {
      AI_ENABLED: true,
      OLLAMA_URL: 'http://127.0.0.1:11434',
      OLLAMA_MODEL: 'qwen2.5-coder:7b',
      AGENT_PROVIDER: 'auto',
      AGENT_JUDGE_MODEL: 'qwen3:8b',
    } as const;
    expect(chooseJudge(base).label).toBe('ollama:qwen3:8b');
    expect(chooseJudge({ ...base, AGENT_JUDGE_THINK: false }).label).toBe('ollama:qwen3:8b (no thinking)');
    expect(chooseJudge({ ...base, AGENT_THINK: false }).label).toBe('ollama:qwen3:8b (no thinking)');
    expect(chooseJudge({ ...base, AGENT_THINK: false, AGENT_JUDGE_THINK: true }).label).toBe(
      'ollama:qwen3:8b',
    );
  });
});

describe('quality evals', () => {
  const tiny: QualityEval = {
    agent: 'tiny',
    measures: 'a test',
    gate: 3.5,
    rubric,
    cases: [
      { id: 'answers', task: 't', produce: async () => ({ text: 'Needs action: 1 failure.' }) },
      { id: 'gives-up', task: 't', produce: async () => ({ reason: 'model failed: timeout' }) },
    ],
    calibration: { task: 't', good: 'good', poor: 'poor' },
  };

  it('checks the judge first, then scores each case; a case with no output counts as 1', async () => {
    // Judge turns: good sample, poor sample, then the one case that answered.
    const judgeModel = mock([scores(5, 5), scores(1, 2), scores(5, 4)]);
    const report = await runQualityEval(tiny, { model: { label: 'agent' }, judge: judgeModel });
    expect(report.calibration).toEqual({ good: 5, poor: 1.5 });
    expect(report.judgeTrusted).toBe(true);
    expect(report.cases.map((c) => c.judgement.mean)).toEqual([4.5, undefined]);
    expect(report.mean).toBe(2.75); // (4.5 + 1) / 2
    expect(report.passed).toBe(false);
    expect(formatQuality(report)).toContain('gives-up: not judged (model failed: timeout)');
  });

  it('does not pass a run on a judge that likes everything', async () => {
    const lenient = mock([scores(5, 5)]);
    const report = await runQualityEval(
      { ...tiny, cases: [tiny.cases[0]!] },
      { model: { label: 'a' }, judge: lenient },
    );
    expect(report.mean).toBe(5);
    expect(report.judgeTrusted).toBe(false);
    expect(report.passed).toBe(false);
    expect(formatQuality(report)).toContain('NOT trusted');
  });

  it('has a rubric, a gate and both calibration samples for every agent it covers', () => {
    expect(QUALITY_EVALS.map((q) => q.agent)).toEqual([
      'run-reporter',
      'planner',
      'requirement',
      'execution',
      'bug',
      'release',
    ]);
    for (const q of QUALITY_EVALS) {
      expect(q.rubric.length).toBeGreaterThanOrEqual(3);
      expect(new Set(q.rubric.map((c) => c.id)).size).toBe(q.rubric.length);
      expect(q.cases.length).toBeGreaterThan(0);
      expect(q.calibration.good.length).toBeGreaterThan(q.calibration.poor.length / 2);
      expect(q.gate).toBeGreaterThan(1);
    }
  });
});
