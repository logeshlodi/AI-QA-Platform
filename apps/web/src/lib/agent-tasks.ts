// The agents page's charts (Phase 11, Sprint A6): what the nightly `aiqa agents eval tasks --record`
// measured, read back from the run history. Each recorded eval adds one "task:summary" result to a
// run of suite "agents"; its metrics are the points. Runs without one (the other agent evals) are
// skipped, so the charts show only the whole-task scores.
import type { TrendPoint } from '@aiqa/dashboard';
import type { StoredRun } from '@aiqa/reporting-engine';
import { shortLabel } from './labels';

export interface AgentTaskTrends {
  /** Share of the failures that ended right, 0 to 100. */
  success: TrendPoint[];
  /** Share of the tool calls that were right, 0 to 100. */
  toolAccuracy: TrendPoint[];
  steps: TrendPoint[];
  minutes: TrendPoint[];
}

/** The last `last` recorded task evals, oldest first; empty lists when none was recorded. */
export function agentTaskTrends(runs: readonly StoredRun[], last = 20): AgentTaskTrends {
  const points = runs
    .filter((r) => r.run.suite === 'agents')
    .flatMap((r) => {
      const summary = r.results.find((x) => x.testId === 'task:summary');
      return summary?.metrics ? [{ at: r.run.startedAt, metrics: summary.metrics }] : [];
    })
    .sort((a, b) => a.at.localeCompare(b.at))
    .slice(-last);
  const series = (metric: string): TrendPoint[] =>
    points.flatMap((p) => {
      const value = p.metrics[metric];
      return typeof value === 'number' ? [{ label: shortLabel(p.at), value }] : [];
    });
  return {
    success: series('success_pct'),
    toolAccuracy: series('tool_accuracy_pct'),
    steps: series('steps_per_task'),
    minutes: series('minutes_per_task'),
  };
}
