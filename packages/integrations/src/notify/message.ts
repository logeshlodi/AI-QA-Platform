import { z } from 'zod';

/**
 * The one message every notifier sends (Slack, Microsoft Teams, email): what ran, what failed (the
 * top five, each with the report's link), and what changed since the run before. It is built from the
 * run history by `aiqa notify`, so a notifier never reads test output itself.
 */
export const TOP_FAILURES = 5;

export const notifyFailureSchema = z.object({
  title: z.string().min(1).max(500),
  /** The spec file, relative to the repository. */
  file: z.string().max(500).default(''),
  /** The first line of the error, colour codes removed. */
  error: z.string().max(500).default(''),
  /** Failed in this run but not in the one before. */
  isNew: z.boolean().default(false),
});
export type NotifyFailure = z.infer<typeof notifyFailureSchema>;

export const notifyRunSchema = z.object({
  /** Which suite ran: "ui", "api" ... */
  suite: z.string().min(1).max(100),
  /** The CI system that ran it: "GitHub Actions", "Jenkins", "Azure DevOps", or "local". */
  pipeline: z.string().max(100).default('local'),
  branch: z.string().max(255).optional(),
  sha: z.string().max(64).optional(),
  /** Where the report (or the CI run) is: every failure links here. */
  reportUrl: z.url().optional(),
  startedAt: z.string(),
  durationMs: z.number().int().min(0),
  total: z.number().int().min(0),
  passed: z.number().int().min(0),
  failed: z.number().int().min(0),
  flaky: z.number().int().min(0),
  skipped: z.number().int().min(0),
  /** Every failure; a message shows the first five, new ones first. */
  failures: z.array(notifyFailureSchema).default([]),
  /** Since the run before of the same suite; absent when this is the first. */
  changes: z
    .object({
      /** Titles that failed now and passed (or were flaky) last time. */
      newlyFailing: z.array(z.string()),
      /** Titles that failed last time and pass now. */
      fixed: z.array(z.string()),
    })
    .optional(),
});
export type NotifyRun = z.infer<typeof notifyRunSchema>;

/** Red when anything failed; a flaky test alone keeps a run green, as the dashboard counts it. */
export const runFailed = (run: Pick<NotifyRun, 'failed'>): boolean => run.failed > 0;

const minutes = (ms: number) => {
  const seconds = Math.round(ms / 1000);
  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
};

/** The headline: "ui failed on main: 3 of 120 tests failed" or "api passed on main: 80 tests". */
export function headline(run: NotifyRun): string {
  const where = run.branch ? ` on ${run.branch}` : '';
  if (runFailed(run))
    return `${run.suite} failed${where}: ${run.failed} of ${run.total} test${run.total === 1 ? '' : 's'} failed`;
  return `${run.suite} passed${where}: ${run.total} test${run.total === 1 ? '' : 's'}`;
}

/** "120 tests: 115 passed, 3 failed, 1 flaky, 1 skipped, in 4m 12s (GitHub Actions, abc1234)". */
export function countsLine(run: NotifyRun): string {
  const parts = [`${run.passed} passed`, `${run.failed} failed`];
  if (run.flaky) parts.push(`${run.flaky} flaky`);
  if (run.skipped) parts.push(`${run.skipped} skipped`);
  const where = [run.pipeline, run.sha?.slice(0, 7)].filter(Boolean).join(', ');
  return `${run.total} tests: ${parts.join(', ')}, in ${minutes(run.durationMs)} (${where})`;
}

/** The failures a message shows: new ones first, then in the order they came, five at most. */
export function topFailures(run: NotifyRun, count = TOP_FAILURES): NotifyFailure[] {
  return [...run.failures].sort((a, b) => Number(b.isNew) - Number(a.isNew)).slice(0, count);
}

/** "and 7 more failures" when there are more than the message shows. */
export function moreFailures(run: NotifyRun, count = TOP_FAILURES): string | undefined {
  const more = run.failures.length - Math.min(count, run.failures.length);
  if (more <= 0) return undefined;
  const noun = more === 1 ? 'failure' : 'failures';
  return `and ${more} more ${noun}`;
}

/** "Since the last run: 2 newly failing, 1 fixed." or "No change since the last run." */
export function changesLine(run: NotifyRun): string {
  if (!run.changes) return 'First recorded run of this suite.';
  const { newlyFailing, fixed } = run.changes;
  if (!newlyFailing.length && !fixed.length) return 'No change since the last run.';
  const parts = [];
  if (newlyFailing.length) parts.push(`${newlyFailing.length} newly failing`);
  if (fixed.length) parts.push(`${fixed.length} fixed`);
  return `Since the last run: ${parts.join(', ')}.`;
}

/** A failure's title with its file: "checkout fails (cart.spec.ts)". */
export function titleWithFile(f: NotifyFailure): string {
  return f.file ? `${f.title} (${f.file})` : f.title;
}

function failureText(f: NotifyFailure): string {
  const line = `- ${f.isNew ? '[new] ' : ''}${titleWithFile(f)}`;
  return f.error ? `${line}\n  ${f.error}` : line;
}

/** The message as plain text: the console's dry run, and the email's text part. */
export function formatNotification(run: NotifyRun): string {
  const failures = topFailures(run).map(failureText);
  const more = moreFailures(run);
  return [
    headline(run),
    countsLine(run),
    ...(failures.length ? ['', 'Failures:', ...failures, ...(more ? [more] : [])] : []),
    '',
    changesLine(run),
    ...(run.changes?.fixed.length ? [`Fixed: ${run.changes.fixed.slice(0, TOP_FAILURES).join('; ')}`] : []),
    ...(run.reportUrl ? ['', `Report: ${run.reportUrl}`] : []),
  ].join('\n');
}
