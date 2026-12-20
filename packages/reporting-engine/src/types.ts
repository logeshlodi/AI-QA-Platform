/** Status of one attempt, as Playwright reports it. */
export type AttemptStatus = 'passed' | 'failed' | 'timedOut' | 'skipped' | 'interrupted';

/** One execution of a suite: `pnpm test:ui` once is one run. */
export interface RunRecord {
  id: string;
  /** Which suite ran: "ui", "api", or any name the reporter was given. */
  suite: string;
  startedAt: string;
  finishedAt: string;
  environment: string;
  gitSha?: string;
  branch?: string;
  /** The CI system that ran it: "GitHub Actions", "Jenkins", "Azure DevOps", or "local". */
  pipeline?: string;
  /**
   * The product (application or team project) the run tested, from AIQA_PRODUCT. Named product
   * because Playwright already uses "project" for a browser. Missing on runs recorded before
   * products existed: those belong to DEFAULT_PRODUCT.
   */
  product?: string;
}

/** One attempt of one test. A test retried twice has three of these in a run. */
export interface ResultRecord {
  runId: string;
  testId: string;
  retry: number;
  title: string;
  file: string;
  project: string;
  status: AttemptStatus;
  durationMs: number;
  errorMessage?: string;
  failureCategory?: string;
  /** Numbers the test recorded with `metric` annotations, e.g. { lcp_ms: 412, transfer_bytes: 337291 }. */
  metrics?: Record<string, number>;
  /** The attempt's Playwright trace (trace.zip), when one was kept: the triage agent reads it. */
  tracePath?: string;
}

export interface StoredRun {
  run: RunRecord;
  results: ResultRecord[];
}
