// The test case to automation eval (Phase 11, Sprint A4), checked offline: every labelled case reads
// as its label says and maps to its labelled site, the rules tell the calibration's good spec from its
// poor one, a scripted judge is trusted only when it does too, and the nightly numbers add up. The
// whole pipeline runs on the laptop (`aiqa agents eval automate`), where a browser and a model are.
import { targets } from '@aiqa/shared';
import { describe, expect, it } from 'vitest';
import {
  AUTOMATE_EVAL_CASES,
  AUTOMATE_EVAL_GATE,
  type AutomateEvalOutcome,
  calibrateSpecJudge,
  expectedCount,
  formatAutomateEval,
  MemoryRunLog,
  pickTarget,
  readTestCases,
  reviewGeneratedSpec,
  SPEC_CALIBRATION,
  SPEC_REVIEW_GATE,
  specCalibrationCase,
  summariseAutomateEval,
  timeForAnotherCase,
  type TargetRef,
  TokenCountingLog,
} from '../src';
import { scriptedModel } from './mock';

const TARGETS: TargetRef[] = Object.entries(targets).map(([name, t]) => ({ name, baseUrl: t.baseUrl }));
const FILE = 'packages/playwright-framework/tests/generated/automate/sd-e06.spec.ts';

describe('the labelled cases', () => {
  it('has 20 cases with unique ids, enough to hold the gate', () => {
    expect(AUTOMATE_EVAL_CASES).toHaveLength(20);
    expect(new Set(AUTOMATE_EVAL_CASES.map((c) => c.id)).size).toBe(20);
    expect(AUTOMATE_EVAL_GATE).toBeLessThanOrEqual(AUTOMATE_EVAL_CASES.length);
  });

  it.each(AUTOMATE_EVAL_CASES.map((c) => [c.id, c] as const))(
    '%s reads as one case with its labelled steps, expected results and site',
    (_id, c) => {
      const cases = readTestCases(c.text, { source: c.source });
      expect(cases).toHaveLength(1);
      const tc = cases[0]!;
      expect(tc.id).toBe(c.id);
      expect(tc.steps).toHaveLength(c.label.steps);
      expect(expectedCount(tc)).toBe(c.label.expected);
      expect(pickTarget(tc, TARGETS).target?.name).toBe(c.label.target);
    },
  );

  it('covers every reader format and holds no password', () => {
    const extensions = new Set(AUTOMATE_EVAL_CASES.map((c) => c.source.split('.').pop()));
    expect([...extensions].sort()).toEqual(['csv', 'feature', 'json', 'txt']);
    for (const c of AUTOMATE_EVAL_CASES) expect(c.text).not.toMatch(/secret_sauce|password\s*[:=]/i);
  });
});

describe("the judge's calibration", () => {
  it('reads the calibration case from the labelled cases', () => {
    expect(specCalibrationCase()).toMatchObject({ id: SPEC_CALIBRATION.caseId });
  });

  it('is told apart by the rules: the good spec passes the gate and the poor one does not', async () => {
    const tc = specCalibrationCase();
    const good = await reviewGeneratedSpec(tc, FILE, SPEC_CALIBRATION.good);
    const poor = await reviewGeneratedSpec(tc, FILE, SPEC_CALIBRATION.poor);
    expect(good).toMatchObject({ scoredBy: 'rules', passes: true });
    expect(good.score).toBeGreaterThanOrEqual(SPEC_REVIEW_GATE);
    expect(good.review.findings.filter((f) => f.severity === 'must')).toEqual([]);
    expect(poor.passes).toBe(false);
    expect(poor.score).toBeLessThan(SPEC_REVIEW_GATE);
  });

  const judged = (score: number) => ({
    answer: {
      scores: ['coverage', 'locators', 'readability', 'independence'].map((criterion) => ({
        criterion,
        score,
        reason: `${criterion} reason`,
      })),
    },
  });

  it('trusts a judge that passes the good spec and fails the poor one', async () => {
    const { model } = scriptedModel([judged(5), judged(2)]);
    const r = await calibrateSpecJudge({ model: { model, label: 'mock' }, log: new MemoryRunLog() });
    expect(r).toEqual({ good: 5, poor: 2, trusted: true });
  });

  it('does not trust a judge that scores both the same', async () => {
    const { model } = scriptedModel([judged(4), judged(4)]);
    const r = await calibrateSpecJudge({ model: { model, label: 'mock' }, log: new MemoryRunLog() });
    expect(r.trusted).toBe(false);
  });

  it('does not trust a judge with no model, and says why', async () => {
    const r = await calibrateSpecJudge({});
    expect(r).toMatchObject({ trusted: false, reason: 'no model configured' });
  });
});

const outcome = (over: Partial<AutomateEvalOutcome> & { id: string }): AutomateEvalOutcome => ({
  stage: 'ready',
  runs: 1,
  runStatus: 'passed',
  score: 5,
  scoredBy: 'rules',
  minutes: 2,
  tokens: 1000,
  reason: 'Ready to approve.',
  ...over,
});

describe('the nightly numbers', () => {
  const outcomes = [
    outcome({ id: 'A' }),
    outcome({ id: 'B', runs: 3, score: 4 }),
    outcome({ id: 'C', stage: 'run', runs: 3, runStatus: 'stopped', score: undefined, minutes: 5 }),
    outcome({ id: 'D', stage: 'generate', runs: 0, runStatus: undefined, score: undefined, tokens: 0 }),
  ];

  it('counts ready cases, pass rates, the mean score and the cost per case', () => {
    expect(summariseAutomateEval(outcomes, { gate: 2 })).toEqual({
      total: 4,
      ready: 2,
      gate: 2,
      passed: true,
      firstTimePass: 0.25,
      withinThree: 0.5,
      meanScore: 4.5,
      minutesPerCase: 2.8,
      tokensPerCase: 750,
      judgeTrusted: undefined,
    });
  });

  it('fails below the gate, and when a judge scored but failed its calibration', () => {
    expect(summariseAutomateEval(outcomes).passed).toBe(false);
    const judgedOutcomes = outcomes.map((o) => ({ ...o, scoredBy: 'judge' as const }));
    expect(summariseAutomateEval(judgedOutcomes, { gate: 2, judgeTrusted: false })).toMatchObject({
      passed: false,
      judgeTrusted: false,
    });
    expect(summariseAutomateEval(judgedOutcomes, { gate: 2, judgeTrusted: true }).passed).toBe(true);
  });

  it('prints the gate first and one line per case', () => {
    const text = formatAutomateEval(summariseAutomateEval(outcomes), outcomes);
    expect(text.split('\n')[0]).toBe(
      'automate: 2 of 4 ready to approve with no hand edits, gate 15 NOT reached',
    );
    expect(text).toContain('  D: generate. Ready to approve.');
    expect(text).toContain('  B: ready, 3 run(s), score 4. Ready to approve.');
  });

  it('adds up the tokens of every call written to the log, and passes each record on', () => {
    const inner = new MemoryRunLog();
    const log = new TokenCountingLog(inner);
    const record = {
      id: 'r',
      agent: 'generator',
      startedAt: '2026-12-16T00:00:00.000Z',
      durationMs: 1,
      model: 'mock',
      source: 'model' as const,
      input: {},
      output: {},
      toolCalls: [],
    };
    log.write({ ...record, tokens: { input: 10, output: 5 } });
    log.write(record);
    expect(log.tokens).toBe(15);
    expect(log.read()).toHaveLength(2);
    log.reset();
    expect(log.tokens).toBe(0);
  });
});

describe('the automate eval budget', () => {
  it('starts a case only when the longest case so far still fits (build 26 started one at 79 of 80)', () => {
    expect(timeForAnotherCase(0, 80, 0)).toBe(true);
    expect(timeForAnotherCase(60, 80, 12)).toBe(true);
    expect(timeForAnotherCase(70, 80, 12)).toBe(false);
    expect(timeForAnotherCase(55, 80, 30)).toBe(false);
  });

  it('keeps a reserve for one slow generation before any case has been timed', () => {
    expect(timeForAnotherCase(66, 80, 0)).toBe(false);
    expect(timeForAnotherCase(65, 80, 0)).toBe(true);
  });
});
