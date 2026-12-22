// Unit tests for the KPIs computed from the run history.
import { describe, expect, it } from 'vitest';
import { computeKpis, type StoredRun } from '../src';
import { run } from './helpers';

const on = (r: StoredRun, pipeline: string | undefined, startedAt?: string, durationMs?: number) => {
  if (pipeline) r.run.pipeline = pipeline;
  if (startedAt) {
    r.run.startedAt = startedAt;
    r.run.finishedAt = new Date(Date.parse(startedAt) + (durationMs ?? 60_000)).toISOString();
  }
  return r;
};
const NOW = new Date('2026-12-01T12:00:00Z');

describe('KPIs from the run history', () => {
  it('gives each pipeline its share of green runs and of green tests', () => {
    const history = [
      on(run({ a: ['passed'], b: ['passed'] }), 'Jenkins', '2026-11-30T01:00:00Z'),
      on(run({ a: ['failed', 'failed'], b: ['passed'] }), 'Jenkins', '2026-11-30T02:00:00Z'),
      on(run({ a: ['failed', 'passed'], b: ['passed'] }), 'GitHub Actions', '2026-11-30T03:00:00Z'),
      on(run({ a: ['passed'] }), undefined, '2026-11-30T04:00:00Z'),
    ];
    const k = computeKpis(history, { now: NOW });
    expect(k.pipelines).toEqual([
      { pipeline: 'Jenkins', runs: 2, greenRuns: 50, testPassRate: 75, lastRunAt: '2026-11-30T02:00:00Z' },
      {
        pipeline: 'GitHub Actions',
        runs: 1,
        greenRuns: 100,
        testPassRate: 100,
        lastRunAt: '2026-11-30T03:00:00Z',
      },
      { pipeline: 'unknown', runs: 1, greenRuns: 100, testPassRate: 100, lastRunAt: '2026-11-30T04:00:00Z' },
    ]);
  });

  it('compares each suite’s last run time with its median', () => {
    const history = [10, 12, 11, 22].map((min, i) =>
      on(run({ a: ['passed'] }, 'api'), 'Jenkins', `2026-11-2${i}T01:00:00Z`, min * 60_000),
    );
    expect(computeKpis(history, { now: NOW }).durations).toEqual([
      { suite: 'api', runs: 4, medianMs: 690_000, lastMs: 1_320_000, lastVsMedianPct: 91 },
    ]);
  });

  it('counts failure categories per day once per failed test, ignoring retries and passes on retry', () => {
    const one = on(
      run({ a: ['failed', 'failed'], b: ['failed', 'passed'], c: ['failed'] }),
      'Jenkins',
      '2026-11-29T01:00:00Z',
    );
    one.results.find((r) => r.testId === 'c')!.failureCategory = 'environment';
    const k = computeKpis([one], { now: NOW });
    expect(k.failuresByDay).toEqual([{ day: '2026-11-29', counts: { test: 1, environment: 1 }, total: 2 }]);
    expect(k.categories).toEqual(['environment', 'test']);
    expect(k.flakyByDay).toEqual([{ day: '2026-11-29', count: 1 }]);
    expect(k.flakyTests).toBe(1);
  });

  it('looks only at the window', () => {
    const old = on(run({ a: ['failed'] }), 'Jenkins', '2026-10-01T01:00:00Z');
    const k = computeKpis([old], { now: NOW, windowDays: 30 });
    expect(k).toMatchObject({ runs: 0, pipelines: [], failuresByDay: [], flakyTests: 0 });
  });
});
