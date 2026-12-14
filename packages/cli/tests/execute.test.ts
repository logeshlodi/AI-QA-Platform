// The execution command's runner reads results back from the run history: only the runs it started
// count, a test that failed then passed on retry is flaky, and the runs it made are named together.
import { describe, expect, it } from 'vitest';
import type { ResultRecord, StoredRun } from '@aiqa/reporting-engine';
import { testsSince } from '../src';

const result = (
  runId: string,
  testId: string,
  status: ResultRecord['status'],
  errorMessage?: string,
  retry = 0,
) =>
  ({
    runId,
    testId,
    retry,
    title: `test ${testId}`,
    file: 'journeys/a.spec.ts',
    project: 'chromium',
    status,
    durationMs: 100,
    errorMessage,
  }) satisfies ResultRecord;
const run = (id: string, day: number, results: ResultRecord[]): StoredRun => ({
  run: {
    id,
    suite: 'ui',
    startedAt: `2026-11-0${day}T10:00:00Z`,
    finishedAt: `2026-11-0${day}T10:05:00Z`,
    environment: 'local',
  },
  results,
});

const RUNS: StoredRun[] = [
  run('old', 1, [result('old', 'a', 'failed', 'stale failure')]),
  run('r2', 2, [
    result('r2', 'a', 'failed', 'Timeout waiting for cart', 0),
    result('r2', 'a', 'passed', undefined, 1),
    result('r2', 'b', 'failed', 'Expected 3 items, got 2', 0),
    result('r2', 'b', 'failed', 'Expected 3 items, got 2', 1),
  ]),
  run('r3', 3, [result('r3', 'c', 'passed')]),
];

describe('testsSince', () => {
  it('keeps only the runs that started at or after the given time, and joins their ids', () => {
    const { runId, tests } = testsSince(RUNS, '2026-11-02T10:00:00Z');
    expect(runId).toBe('r2+r3');
    expect(tests.map((t) => t.title)).toEqual(['test a', 'test b', 'test c']);
  });

  it('reads a test that failed and then passed on retry as flaky, with its first error', () => {
    const { tests } = testsSince(RUNS, '2026-11-02T00:00:00Z');
    expect(tests[0]).toMatchObject({
      status: 'flaky',
      attempts: 2,
      passedOnRetry: 1,
      error: 'Timeout waiting for cart',
      project: 'chromium',
    });
    expect(tests[1]).toMatchObject({ status: 'failed', attempts: 2, passedOnRetry: 0 });
    expect(tests[2]).not.toHaveProperty('error');
  });

  it('says no run was recorded when nothing ran after the time', () => {
    expect(testsSince(RUNS, '2026-12-01T00:00:00Z')).toEqual({ runId: 'no-run-recorded', tests: [] });
  });
});
