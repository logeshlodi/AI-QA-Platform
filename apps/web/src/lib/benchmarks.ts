// The KPI page's benchmark figures (Phase 12, Sprint I7): healing success rate, average triage time
// and flaky reduction since quarantine, from the heal audit, the agent run log and the run history.
import { readQuarantine } from '@aiqa/shared';
import {
  flakyReduction,
  healingSuccess,
  quarantineStart,
  triageTime,
  type FlakyBenchmark,
  type HealingBenchmark,
  type StoredRun,
  type TriageBenchmark,
} from '@aiqa/reporting-engine';
import { listQuarantine } from './quarantine';

export interface Benchmarks {
  healing?: HealingBenchmark;
  triage?: TriageBenchmark;
  flaky?: FlakyBenchmark;
}

/** Where the quarantine began: the repository's quarantine.json and the chat's approved entries. */
function quarantineSince(): string | undefined {
  let repo: { since?: string }[] = [];
  try {
    repo = readQuarantine();
  } catch {
    // a quarantine.json that does not parse: the figure waits until it does
  }
  return quarantineStart([...repo, ...listQuarantine()]);
}

export function benchmarks(
  runs: readonly StoredRun[],
  heals: readonly { outcome: string }[],
  agentRuns: readonly { agent: string; durationMs: number; source: string }[],
  since = quarantineSince(),
): Benchmarks {
  return {
    healing: healingSuccess(heals),
    triage: triageTime(agentRuns),
    flaky: flakyReduction(runs, since),
  };
}

/** The tiles' words: a figure, or why there is none yet. */
export function benchmarkTiles(b: Benchmarks): { label: string; value: string; hint: string }[] {
  const flaky = b.flaky;
  let flakyValue = 'Not measured yet';
  let flakyHint = 'no test has been quarantined';
  if (flaky) {
    flakyValue = flaky.reductionPct === undefined ? 'Not measured yet' : `${flaky.reductionPct}%`;
    flakyHint =
      flaky.reductionPct === undefined
        ? `needs runs before and after ${flaky.since.slice(0, 10)}, and a flaky test before it`
        : `${flaky.before.flakyPerRun} flaky tests a run before ${flaky.since.slice(0, 10)}, ${flaky.after.flakyPerRun} since`;
  }
  const triage = b.triage;
  const sides = triage
    ? [
        triage.model ? `model ${triage.model.meanSeconds} s` : '',
        triage.rules ? `rules alone ${triage.rules.meanSeconds} s` : '',
      ].filter(Boolean)
    : [];
  return [
    {
      label: 'Healing success',
      value: b.healing ? `${b.healing.ratePct}%` : 'Not measured yet',
      hint: b.healing
        ? `${b.healing.healed} of ${b.healing.attempts} heal attempts healed`
        : 'no heal attempts recorded',
    },
    {
      label: 'Average triage time',
      value: triage ? `${triage.meanSeconds} s` : 'Not measured yet',
      hint: triage
        ? `${triage.runs} triage run${triage.runs === 1 ? '' : 's'}; ${sides.join(', ')}`
        : 'no triage runs in the agent log',
    },
    { label: 'Flaky reduction since quarantine', value: flakyValue, hint: flakyHint },
  ];
}
