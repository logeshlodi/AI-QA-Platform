// Benchmark figures for the KPI page (Phase 12, Sprint I7): healing success rate, average triage time
// and flaky reduction since quarantine. Each is computed from what the platform already records (the
// heal audit, the agent run log and the run history) and is undefined until there is something to
// measure, so the page shows "not measured yet" rather than a made-up zero.
import { outcomesOf } from './analysis';
import type { StoredRun } from './types';

export interface HealingBenchmark {
  attempts: number;
  healed: number;
  /** healed / attempts, in percent, one decimal. */
  ratePct: number;
}

/** Share of heal attempts that healed (the others were refused or only suggested). */
export function healingSuccess(events: readonly { outcome: string }[]): HealingBenchmark | undefined {
  if (!events.length) return undefined;
  const healed = events.filter((e) => e.outcome === 'healed').length;
  return { attempts: events.length, healed, ratePct: Math.round((healed / events.length) * 1000) / 10 };
}

export interface TriageBenchmark {
  runs: number;
  /** Mean time from a failure to its verdict, in seconds, one decimal. */
  meanSeconds: number;
  /** The same for verdicts the model gave, and for those the rules gave alone, when there are any. */
  model?: { runs: number; meanSeconds: number };
  rules?: { runs: number; meanSeconds: number };
}

const meanSeconds = (ms: readonly number[]) =>
  Math.round((ms.reduce((a, b) => a + b, 0) / ms.length / 1000) * 10) / 10;

/** Average triage time from the agent run log's triage runs. */
export function triageTime(
  records: readonly { agent: string; durationMs: number; source: string }[],
): TriageBenchmark | undefined {
  const triage = records.filter((r) => r.agent === 'triage' && Number.isFinite(r.durationMs));
  if (!triage.length) return undefined;
  const side = (source: string) => {
    const ms = triage.filter((r) => r.source === source).map((r) => r.durationMs);
    return ms.length ? { runs: ms.length, meanSeconds: meanSeconds(ms) } : undefined;
  };
  const model = side('model');
  const rules = side('rules');
  return {
    runs: triage.length,
    meanSeconds: meanSeconds(triage.map((r) => r.durationMs)),
    ...(model ? { model } : {}),
    ...(rules ? { rules } : {}),
  };
}

export interface FlakyBenchmark {
  /** When the first test went into quarantine. */
  since: string;
  before: { runs: number; flakyPerRun: number };
  after: { runs: number; flakyPerRun: number };
  /** How much less often a run had a flaky test after quarantine, in percent; undefined without both sides. */
  reductionPct?: number;
}

/**
 * Flaky tests per run (passed only on a retry) before and after the quarantine started, over the
 * gated suites; the quarantine's own suites ("<suite>-quarantine") and the agents' evals are left out.
 */
export function flakyReduction(
  runs: readonly StoredRun[],
  since: string | undefined,
): FlakyBenchmark | undefined {
  if (!since) return undefined;
  const gated = runs.filter((r) => !r.run.suite.endsWith('-quarantine') && !r.run.suite.startsWith('agents'));
  const side = (list: readonly StoredRun[]) => {
    const flaky = list.map((r) => outcomesOf(r.results).filter((o) => o.outcome === 'flaky').length);
    return {
      runs: list.length,
      flakyPerRun: list.length ? Math.round((flaky.reduce((a, b) => a + b, 0) / list.length) * 100) / 100 : 0,
    };
  };
  const before = side(gated.filter((r) => r.run.startedAt < since));
  const after = side(gated.filter((r) => r.run.startedAt >= since));
  const reductionPct =
    before.runs && after.runs && before.flakyPerRun > 0
      ? Math.round(((before.flakyPerRun - after.flakyPerRun) / before.flakyPerRun) * 1000) / 10
      : undefined;
  return { since, before, after, ...(reductionPct === undefined ? {} : { reductionPct }) };
}

/** The earliest quarantine date among the entries, whatever their field is called. */
export function quarantineStart(entries: readonly { since?: string; at?: string }[]): string | undefined {
  const dates = entries.map((e) => e.since ?? e.at).filter((d): d is string => Boolean(d));
  return dates.length ? [...dates].sort((a, b) => a.localeCompare(b))[0] : undefined;
}
