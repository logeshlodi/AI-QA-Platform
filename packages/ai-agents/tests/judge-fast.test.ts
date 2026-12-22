// Unit tests for the fast judge and how its timing is reported.
import { describe, expect, it } from 'vitest';
import {
  formatJudgeTiming,
  JUDGE_FAST_SYSTEM,
  JUDGE_SYSTEM,
  judge,
  MemoryRunLog,
  runQualityEval,
  type Criterion,
  type QualityEval,
} from '../src';
import { scriptedModel } from './mock';

const rubric: Criterion[] = [{ id: 'verdict-first', question: 'Does it open with a verdict?' }];
const answer = (score: number) => ({
  answer: { scores: [{ criterion: 'verdict-first', score, reason: 'r' }] },
});
const sentSystem = (prompts: unknown[]) => JSON.stringify(prompts[0]);

describe('the fast judge', () => {
  it('sends the shorter prompt and logs it as judge-fast', async () => {
    const script = scriptedModel([answer(4)]);
    const log = new MemoryRunLog();
    const j = await judge('task', 'output', rubric, {
      model: { model: script.model, label: 'm' },
      log,
      fast: true,
    });
    expect(j).toMatchObject({ mean: 4, source: 'model' });
    expect(sentSystem(script.prompts)).toContain('at most 12 words');
    expect(log.records[0]!.prompt).toBe('judge-fast@1');
    expect(JUDGE_FAST_SYSTEM.length).toBeLessThan(JUDGE_SYSTEM.length);
  });

  it('keeps the full prompt without --fast', async () => {
    const script = scriptedModel([answer(4)]);
    const log = new MemoryRunLog();
    await judge('task', 'output', rubric, { model: { model: script.model, label: 'm' }, log });
    expect(sentSystem(script.prompts)).toContain('Be strict');
    expect(log.records[0]!.prompt).toBe('judge@1');
  });

  it('is calibrated the same way: a quality eval passes the flag to every judgement', async () => {
    const script = scriptedModel([answer(5), answer(1), answer(4)]);
    const log = new MemoryRunLog();
    const q: QualityEval = {
      agent: 'x',
      measures: 'm',
      rubric,
      gate: 3.5,
      calibration: { task: 't', good: 'good', poor: 'poor' },
      cases: [{ id: 'c1', task: 't', produce: async () => ({ text: 'an answer' }) }],
    };
    const report = await runQualityEval(q, {
      model: { label: 'off' },
      judge: { model: script.model, label: 'm' },
      log,
      fast: true,
    });
    expect(report).toMatchObject({ judgeTrusted: true, passed: true, calibration: { good: 5, poor: 1 } });
    expect(log.records.map((r) => r.prompt)).toEqual(['judge-fast@1', 'judge-fast@1', 'judge-fast@1']);
  });
});

describe('formatJudgeTiming', () => {
  it('says whether the fast judge met the 20-minute goal and kept its calibration', () => {
    expect(formatJudgeTiming({ minutes: 14.2, trusted: 6, rubrics: 6, fast: true })).toBe(
      'Judged in 14.2 minutes with the fast judge, under the 20-minute goal; the judge told good from poor on 6 of 6 rubrics. Both hold: the fast judge can become the default.',
    );
    expect(formatJudgeTiming({ minutes: 14.2, trusted: 5, rubrics: 6, fast: true })).toMatch(
      /Keep the full judge as the default for now\.$/,
    );
    expect(formatJudgeTiming({ minutes: 31, trusted: 6, rubrics: 6, fast: true })).toContain(
      'over the 20-minute goal',
    );
    expect(formatJudgeTiming({ minutes: 44, trusted: 6, rubrics: 6, fast: false })).toBe(
      'Judged in 44.0 minutes; the judge told good from poor on 6 of 6 rubrics.',
    );
  });
});
