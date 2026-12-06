import { detectFlaky, outcomesOf, summarize } from './analysis';
import type { StoredRun } from './types';

/**
 * The numbers a team lead watches: how often each pipeline is green, how long each suite takes, why
 * tests fail and how that changes, and how many tests cannot be trusted. Pure functions over the run
 * history, so the web app's KPI page and any report can share them.
 */

export interface PipelineKpi {
  pipeline: string;
  runs: number;
  /** Runs where every executed test ended green (flaky counts as green), 0 to 100. */
  greenRuns: number;
  /** Share of executed tests that ended green across those runs, 0 to 100. */
  testPassRate: number;
  lastRunAt: string;
}

export interface SuiteDurationKpi {
  suite: string;
  runs: number;
  medianMs: number;
  lastMs: number;
  /** Change of the last run against the median, in percent (positive: slower). */
  lastVsMedianPct: number;
}

export interface CategoryDay {
  /** YYYY-MM-DD, UTC. */
  day: string;
  counts: Record<string, number>;
  total: number;
}

export interface Kpis {
  windowDays: number;
  runs: number;
  pipelines: PipelineKpi[];
  durations: SuiteDurationKpi[];
  categories: string[];
  failuresByDay: CategoryDay[];
  flakyTests: number;
  /** Flaky outcomes (passed on a retry) per day, for a trend. */
  flakyByDay: { day: string; count: number }[];
}

const pct = (part: number, whole: number) => (whole === 0 ? 100 : Math.round((part / whole) * 1000) / 10);
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length === 0 ? 0 : s.length % 2 ? s[mid]! : Math.round((s[mid - 1]! + s[mid]!) / 2);
};
const dayOf = (iso: string) => iso.slice(0, 10);

/** Runs recorded before the pipeline was stored count as "unknown", not as local. */
export const pipelineOf = (run: StoredRun) => run.run.pipeline ?? 'unknown';

/**
 * KPIs over the runs that started in the last `windowDays` days before `now`.
 * Failure categories come from the triage rules the reporter applied (failureCategory), counted once
 * per failed test per run (its last attempt), so retries do not inflate them.
 */
export function computeKpis(history: StoredRun[], options: { now?: Date; windowDays?: number } = {}): Kpis {
  const windowDays = options.windowDays ?? 30;
  const since = (options.now ?? new Date()).getTime() - windowDays * 86_400_000;
  const runs = history
    .filter((r) => Date.parse(r.run.startedAt) >= since)
    .sort((a, b) => a.run.startedAt.localeCompare(b.run.startedAt));

  const byPipeline = new Map<string, StoredRun[]>();
  for (const r of runs) byPipeline.set(pipelineOf(r), [...(byPipeline.get(pipelineOf(r)) ?? []), r]);
  const pipelines = [...byPipeline.entries()]
    .map(([pipeline, rs]) => {
      const summaries = rs.map(summarize);
      const executed = summaries.reduce((n, s) => n + s.passed + s.flaky + s.failed, 0);
      const green = summaries.reduce((n, s) => n + s.passed + s.flaky, 0);
      return {
        pipeline,
        runs: rs.length,
        greenRuns: pct(summaries.filter((s) => s.failed === 0).length, rs.length),
        testPassRate: pct(green, executed),
        lastRunAt: rs.at(-1)!.run.startedAt,
      };
    })
    .sort((a, b) => b.runs - a.runs || a.pipeline.localeCompare(b.pipeline));

  const bySuite = new Map<string, number[]>();
  for (const r of runs)
    bySuite.set(r.run.suite, [...(bySuite.get(r.run.suite) ?? []), summarize(r).durationMs]);
  const durations = [...bySuite.entries()]
    .map(([suite, ms]) => {
      const m = median(ms);
      const last = ms.at(-1)!;
      return {
        suite,
        runs: ms.length,
        medianMs: m,
        lastMs: last,
        lastVsMedianPct: m === 0 ? 0 : Math.round(((last - m) / m) * 100),
      };
    })
    .sort((a, b) => a.suite.localeCompare(b.suite));

  const days = new Map<string, Record<string, number>>();
  const flakyDays = new Map<string, number>();
  for (const r of runs) {
    const day = dayOf(r.run.startedAt);
    const counts = days.get(day) ?? {};
    const lastAttempt = new Map<string, (typeof r.results)[number]>();
    for (const x of r.results) {
      const key = `${x.testId}:${x.project}`;
      if ((lastAttempt.get(key)?.retry ?? -1) < x.retry) lastAttempt.set(key, x);
    }
    for (const x of lastAttempt.values())
      if (x.status === 'failed' || x.status === 'timedOut' || x.status === 'interrupted') {
        const category = x.failureCategory ?? 'unknown';
        counts[category] = (counts[category] ?? 0) + 1;
      }
    days.set(day, counts);
    flakyDays.set(
      day,
      (flakyDays.get(day) ?? 0) + outcomesOf(r.results).filter((o) => o.outcome === 'flaky').length,
    );
  }
  const failuresByDay = [...days.entries()]
    .map(([day, counts]) => ({ day, counts, total: Object.values(counts).reduce((a, b) => a + b, 0) }))
    .sort((a, b) => a.day.localeCompare(b.day));
  const categories = [...new Set(failuresByDay.flatMap((d) => Object.keys(d.counts)))].sort((a, b) =>
    a.localeCompare(b),
  );

  return {
    windowDays,
    runs: runs.length,
    pipelines,
    durations,
    categories,
    failuresByDay,
    flakyTests: detectFlaky(runs).length,
    flakyByDay: [...flakyDays.entries()]
      .map(([day, count]) => ({ day, count }))
      .sort((a, b) => a.day.localeCompare(b.day)),
  };
}
