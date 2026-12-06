import { outcomesOf, type StoredRun } from '@aiqa/reporting-engine';
import type { QuarantinedTest } from '@aiqa/shared';
import type { FlakyFinding } from './agent';

/** The quarantine job records its runs as "<suite>-quarantine" (AIQA_HISTORY in the CI job). */
export const quarantineSuite = (suite: string) => `${suite}-quarantine`;

export interface QuarantineReview {
  test: QuarantinedTest;
  /** Green quarantine runs in a row, newest first, since it was quarantined. */
  greenInARow: number;
  /** Quarantine runs since it was quarantined that included it. */
  runs: number;
  release: boolean;
}

/** History title is "describe › title"; the quarantine entry holds the test title alone. */
const sameTest = (historyTitle: string, title: string) =>
  historyTitle === title || historyTitle.endsWith(` › ${title}`);

/**
 * For each quarantined test: how many quarantine runs in a row it has passed (every project it ran in
 * passed, first time: a pass on retry is still flaky). Released after `releaseAfter` in a row.
 */
export function reviewQuarantine(tests: QuarantinedTest[], history: StoredRun[]): QuarantineReview[] {
  return tests.map((test) => {
    const runs = history
      .filter((r) => r.run.suite === quarantineSuite(test.suite) && r.run.startedAt >= test.since)
      .sort((a, b) => b.run.startedAt.localeCompare(a.run.startedAt))
      .map((r) => outcomesOf(r.results).filter((o) => sameTest(o.title, test.title)))
      .filter((outcomes) => outcomes.length > 0);
    let greenInARow = 0;
    for (const outcomes of runs) {
      if (!outcomes.every((o) => o.outcome === 'passed')) break;
      greenInARow++;
    }
    return { test, greenInARow, runs: runs.length, release: greenInARow >= test.releaseAfter };
  });
}

/**
 * Entries for the flaky hunter's confirmed findings (passed and failed when rerun now) that are not
 * quarantined already. "quiet" and "broken" are left out: one needs watching, the other fixing.
 */
export function quarantineFromFindings(
  findings: FlakyFinding[],
  existing: QuarantinedTest[],
  options: { suite: string; now?: Date },
): QuarantinedTest[] {
  const since = (options.now ?? new Date()).toISOString();
  return findings
    .filter((f) => f.verdict === 'confirmed')
    .map((f) => ({ ...f, title: f.test.title.split(' › ').pop() ?? f.test.title }))
    .filter((f) => !existing.some((e) => e.suite === options.suite && e.title === f.title))
    .map((f) => ({
      title: f.title,
      file: f.test.file,
      suite: options.suite,
      reason: `${f.diagnosis.cause}: ${f.diagnosis.fix}`.slice(0, 300),
      addedBy: 'flaky-hunter',
      since,
      releaseAfter: 10,
    }));
}
