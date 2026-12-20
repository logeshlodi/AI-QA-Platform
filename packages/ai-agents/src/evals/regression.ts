// Prompt regression (Phase 12, Sprint I7). Every system prompt has a version (prompt-versions.ts),
// and `aiqa agents eval --record` now records the version each agent's score was measured with. When
// a prompt's version goes up, its first scores are compared with the last score of the version before;
// a drop of more than the allowed points is a regression, and the nightly can fail on it.
//
// Off by default: the agents nightly turns it on with PROMPT_REGRESSION=true once Phase 11's laptop
// runs are closed, so the Phase 11 numbers are measured as they are.
import type { StoredRun } from '@aiqa/reporting-engine';
import { PROMPT_VERSIONS, type PromptId } from '../prompt-versions';

/** Which prompt each eval measures: the eval's agent name is not always the prompt's id. */
export const EVAL_PROMPTS: Record<string, PromptId> = {
  triage: 'triage',
  flaky: 'flaky',
  accessibility: 'a11y',
  'run-reporter': 'reporter',
  'test-data': 'data',
  'api-tester': 'api',
  planner: 'planner',
  generator: 'generator',
  'healing-review': 'healing',
  review: 'review',
  requirement: 'requirement',
  execution: 'execution',
  bug: 'bug',
  release: 'release',
};

/** The prompt version an eval measures today, or undefined for an eval with no prompt of its own. */
export const evalPromptVersion = (agent: string): number | undefined => {
  const id = EVAL_PROMPTS[agent];
  return id ? PROMPT_VERSIONS[id] : undefined;
};

/** One recorded score: an agent's gate result on one night, with the prompt version it was run on. */
export interface PromptScore {
  agent: string;
  version: number;
  /** Share of cases passed, in percent. */
  pct: number;
  runId: string;
  at: string;
}

/**
 * Every recorded gate score that carries its prompt version, oldest first. Runs with the retrieve
 * tool ("<agent>:gate [rag]") are left out: they measure the index too, not only the prompt.
 */
export function promptScores(runs: readonly StoredRun[], suite = 'agents'): PromptScore[] {
  const scores: PromptScore[] = [];
  const ordered = [...runs]
    .filter((r) => r.run.suite === suite)
    .sort((a, b) => a.run.startedAt.localeCompare(b.run.startedAt));
  for (const { run, results } of ordered) {
    for (const r of results) {
      if (!r.testId.endsWith(':gate')) continue;
      const version = r.metrics?.prompt_version;
      const pct = r.metrics?.accuracy_pct;
      if (version === undefined || pct === undefined) continue;
      scores.push({
        agent: r.testId.slice(0, -':gate'.length),
        version,
        pct,
        runId: run.id,
        at: run.startedAt,
      });
    }
  }
  return scores;
}

export interface RegressionRow {
  agent: string;
  version: number;
  pct: number;
  /** The version before, and its last recorded score, when there is one. */
  previous?: { version: number; pct: number };
  /** Points lost against the version before (negative when it got better). */
  drop?: number;
  verdict: 'regressed' | 'held' | 'improved' | 'first version' | 'no earlier version recorded';
}

/**
 * Each agent's latest score against the last score of its previous prompt version. A version that
 * only ever ran on its own has nothing to compare: the per-night gate and the quality trend watch it.
 */
export function promptRegression(scores: readonly PromptScore[], maxDrop = 5): RegressionRow[] {
  const byAgent = new Map<string, PromptScore[]>();
  for (const s of scores) byAgent.set(s.agent, [...(byAgent.get(s.agent) ?? []), s]);
  const rows: RegressionRow[] = [];
  for (const [agent, list] of [...byAgent].sort(([a], [b]) => a.localeCompare(b))) {
    const latest = list.at(-1)!;
    const before = list.filter((s) => s.version < latest.version);
    if (!before.length) {
      rows.push({
        agent,
        version: latest.version,
        pct: latest.pct,
        verdict: latest.version === 1 ? 'first version' : 'no earlier version recorded',
      });
      continue;
    }
    const previousVersion = Math.max(...before.map((s) => s.version));
    const previous = before.filter((s) => s.version === previousVersion).at(-1)!;
    const drop = Math.round((previous.pct - latest.pct) * 10) / 10;
    let verdict: RegressionRow['verdict'] = 'held';
    if (drop > maxDrop) verdict = 'regressed';
    else if (drop < 0) verdict = 'improved';
    rows.push({
      agent,
      version: latest.version,
      pct: latest.pct,
      previous: { version: previous.version, pct: previous.pct },
      drop,
      verdict,
    });
  }
  return rows;
}

/** The table the nightly prints and archives. */
export function formatPromptRegression(rows: readonly RegressionRow[], maxDrop = 5): string {
  if (!rows.length)
    return 'Prompt regression: no recorded scores carry a prompt version yet (aiqa agents eval all --record).';
  const regressed = rows.filter((r) => r.verdict === 'regressed');
  const lines = [
    regressed.length
      ? `Prompt regression: ${regressed.length} prompt(s) dropped more than ${maxDrop} points against the version before (${regressed.map((r) => r.agent).join(', ')}).`
      : `Prompt regression: no prompt dropped more than ${maxDrop} points against the version before.`,
    '',
    '| Agent | Prompt | Score | Version before | Change | Verdict |',
    '| --- | --- | --- | --- | --- | --- |',
  ];
  for (const r of rows) {
    const before = r.previous ? `v${r.previous.version}: ${r.previous.pct}%` : '-';
    const change = r.drop === undefined ? '-' : `${r.drop > 0 ? '-' : '+'}${Math.abs(r.drop)} pts`;
    lines.push(`| ${r.agent} | v${r.version} | ${r.pct}% | ${before} | ${change} | ${r.verdict} |`);
  }
  return lines.join('\n');
}
