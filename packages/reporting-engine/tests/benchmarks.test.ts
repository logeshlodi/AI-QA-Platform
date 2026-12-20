import { describe, expect, it } from 'vitest';
import { flakyReduction, healingSuccess, quarantineStart, triageTime, type StoredRun } from '../src';

/** A run of `suite` on `day` whose tests are passed, failed or flaky (failed once, passed on a retry). */
function run(suite: string, day: number, tests: ('passed' | 'flaky')[]): StoredRun {
  const id = `${suite}-${day}`;
  const startedAt = `2026-12-${String(day).padStart(2, '0')}T10:00:00.000Z`;
  const base = { runId: id, title: 't', file: 'f.spec.ts', project: 'chromium', durationMs: 1 };
  return {
    run: { id, suite, startedAt, finishedAt: startedAt, environment: 'ci' },
    results: tests.flatMap((t, i) =>
      t === 'flaky'
        ? [
            { ...base, testId: `t${i}`, retry: 0, status: 'failed' as const },
            { ...base, testId: `t${i}`, retry: 1, status: 'passed' as const },
          ]
        : [{ ...base, testId: `t${i}`, retry: 0, status: 'passed' as const }],
    ),
  };
}

describe('healingSuccess', () => {
  it('is the share of heal attempts that healed', () => {
    expect(healingSuccess([{ outcome: 'healed' }, { outcome: 'refused' }, { outcome: 'healed' }])).toEqual({
      attempts: 3,
      healed: 2,
      ratePct: 66.7,
    });
    expect(healingSuccess([])).toBeUndefined();
  });
});

describe('triageTime', () => {
  it('is the mean triage time, overall and by who answered', () => {
    expect(
      triageTime([
        { agent: 'triage', durationMs: 120_000, source: 'model' },
        { agent: 'triage', durationMs: 180_000, source: 'model' },
        { agent: 'triage', durationMs: 30, source: 'rules' },
        { agent: 'planner', durationMs: 900_000, source: 'model' },
      ]),
    ).toEqual({
      runs: 3,
      meanSeconds: 100,
      model: { runs: 2, meanSeconds: 150 },
      rules: { runs: 1, meanSeconds: 0 },
    });
    expect(triageTime([{ agent: 'planner', durationMs: 1, source: 'model' }])).toBeUndefined();
  });
});

describe('flakyReduction', () => {
  const history = [
    run('ui', 10, ['flaky', 'flaky', 'passed']),
    run('ui', 11, ['flaky', 'passed']),
    run('ui', 15, ['passed', 'passed']),
    run('ui', 16, ['flaky', 'passed']),
    run('ui-quarantine', 16, ['flaky', 'flaky']), // the quarantine's own runs are not the gate
    run('agents', 16, ['flaky']),
  ];

  it('compares flaky tests per run before and after the quarantine started', () => {
    expect(flakyReduction(history, '2026-12-14T00:00:00.000Z')).toEqual({
      since: '2026-12-14T00:00:00.000Z',
      before: { runs: 2, flakyPerRun: 1.5 },
      after: { runs: 2, flakyPerRun: 0.5 },
      reductionPct: 66.7,
    });
  });

  it('has no figure without a quarantine, or without runs on both sides', () => {
    expect(flakyReduction(history, undefined)).toBeUndefined();
    expect(flakyReduction(history, '2026-12-01T00:00:00.000Z')!.reductionPct).toBeUndefined();
  });

  it('takes the earliest quarantine date, from either kind of entry', () => {
    expect(quarantineStart([{ since: '2026-12-14T00:00:00Z' }, { at: '2026-12-12T08:00:00Z' }, {}])).toBe(
      '2026-12-12T08:00:00Z',
    );
    expect(quarantineStart([])).toBeUndefined();
  });
});
