// Unit tests for reviewing quarantined tests and quarantining tests from the flaky hunter's
// findings.
import type { StoredRun } from '@aiqa/reporting-engine';
import type { QuarantinedTest } from '@aiqa/shared';
import { describe, expect, it } from 'vitest';
import { quarantineFromFindings, reviewQuarantine, type FlakyFinding } from '../src';

const test: QuarantinedTest = {
  title: 'the cart shows the total',
  suite: 'ui',
  reason: 'timing',
  addedBy: 'flaky-hunter',
  since: '2026-12-01T00:00:00.000Z',
  releaseAfter: 3,
};

let n = 0;
const run = (
  day: number,
  status: 'passed' | 'failed',
  opts: { suite?: string; retryPass?: boolean } = {},
): StoredRun => {
  const id = `r${++n}`;
  const at = `2026-12-${String(day).padStart(2, '0')}T03:00:00.000Z`;
  const base = {
    runId: id,
    testId: 't1',
    title: 'Cart › the cart shows the total',
    file: 'cart.spec.ts',
    project: 'chromium',
    durationMs: 1,
  };
  const results = opts.retryPass
    ? [
        { ...base, retry: 0, status: 'failed' as const },
        { ...base, retry: 1, status: 'passed' as const },
      ]
    : [{ ...base, retry: 0, status }];
  return {
    run: { id, suite: opts.suite ?? 'ui-quarantine', startedAt: at, finishedAt: at, environment: 'ci' },
    results,
  };
};

describe('reviewQuarantine', () => {
  it('counts green quarantine runs in a row, newest first, and releases at the threshold', () => {
    const [r] = reviewQuarantine(
      [{ ...test, since: '2026-12-02T00:00:00.000Z' }],
      [run(2, 'failed'), run(3, 'passed'), run(4, 'passed'), run(5, 'passed')],
    );
    expect(r).toMatchObject({ greenInARow: 3, runs: 4, release: true });
  });

  it('a failure or a pass only on retry resets the count', () => {
    expect(reviewQuarantine([test], [run(3, 'passed'), run(4, 'failed'), run(5, 'passed')])[0]).toMatchObject(
      { greenInARow: 1, release: false },
    );
    expect(
      reviewQuarantine(
        [test],
        [run(3, 'passed'), run(4, 'passed'), run(5, 'passed', { retryPass: true })],
      )[0]!.greenInARow,
    ).toBe(0);
  });

  it('only runs of the quarantine suite since it was quarantined count', () => {
    const [r] = reviewQuarantine(
      [{ ...test, since: '2026-12-02T00:00:00.000Z' }],
      [run(1, 'passed'), run(2, 'passed', { suite: 'ui' }), run(3, 'passed'), run(4, 'passed')],
    );
    expect(r).toMatchObject({ greenInARow: 2, runs: 2, release: false }); // 1 Dec is before "since"; 2 Dec was a normal run
  });
});

describe('quarantineFromFindings', () => {
  const finding = (title: string, verdict: FlakyFinding['verdict']): FlakyFinding =>
    ({
      test: { testId: title, title: `Cart › ${title}`, file: 'tests/cart.spec.ts' },
      verdict,
      diagnosis: { cause: 'timing', explanation: '', fix: 'wait for the cart response', source: 'rules' },
      quarantineNote: '',
    }) as unknown as FlakyFinding;

  it('adds confirmed flaky tests once, by their own title, with the cause and the fix', () => {
    const now = new Date('2026-12-02T00:00:00.000Z');
    const added = quarantineFromFindings(
      [
        finding('new one', 'confirmed'),
        finding('quiet one', 'quiet'),
        finding('broken one', 'broken'),
        finding('the cart shows the total', 'confirmed'),
      ],
      [test],
      { suite: 'ui', now },
    );
    expect(added).toEqual([
      {
        title: 'new one',
        file: 'tests/cart.spec.ts',
        suite: 'ui',
        reason: 'timing: wait for the cart response',
        addedBy: 'flaky-hunter',
        since: '2026-12-02T00:00:00.000Z',
        releaseAfter: 10,
      },
    ]);
  });
});
