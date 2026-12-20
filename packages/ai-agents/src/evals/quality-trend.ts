// Agent quality trends (Phase 12, Sprint I7): the judged score per agent per night, from the runs
// `aiqa agents judge all --record` saves (suite "agents-quality", one "<agent>:gate" result a night
// with its mean score), with each agent's gate. A score that fell more than 0.5 below the night before
// is a drop: `aiqa agents quality-trend --strict` exits 1 on one, and the Jenkins and Azure DevOps
// nightlies mark their builds unstable for it. A model having a bad night is news, not a broken build.
import type { StoredRun } from '@aiqa/reporting-engine';
import { QUALITY_EVALS } from './quality';

export interface QualityPoint {
  at: string;
  score: number;
  /** Whether the judge told the good sample from the poor one that night (its score proves nothing if not). */
  trusted: boolean;
}

export interface QualityTrend {
  agent: string;
  /** The lowest mean score a night may have, from the agent's quality eval. */
  gate?: number;
  points: QualityPoint[];
}

/** Each agent's judged nights, oldest first, the last `nights` of them. Agents in name order. */
export function qualityTrends(
  runs: readonly StoredRun[],
  nights = 20,
  suite = 'agents-quality',
): QualityTrend[] {
  const byAgent = new Map<string, QualityPoint[]>();
  const ordered = [...runs]
    .filter((r) => r.run.suite === suite)
    .sort((a, b) => a.run.startedAt.localeCompare(b.run.startedAt));
  for (const { run, results } of ordered) {
    for (const r of results) {
      const score = r.metrics?.quality_score;
      if (!r.testId.endsWith(':gate') || score === undefined) continue;
      const agent = r.testId.slice(0, -':gate'.length);
      // The CLI records a gate result with no error message when the judge was trusted.
      const trusted = !/did not tell the good sample/.test(r.errorMessage ?? '');
      byAgent.set(agent, [...(byAgent.get(agent) ?? []), { at: run.startedAt, score, trusted }]);
    }
  }
  return [...byAgent]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([agent, points]) => ({
      agent,
      gate: QUALITY_EVALS.find((q) => q.agent === agent)?.gate,
      points: points.slice(-nights),
    }));
}

export interface QualityDrop {
  agent: string;
  from: number;
  to: number;
  drop: number;
}

/**
 * Agents whose latest trusted night scored more than `maxDrop` below their trusted night before.
 * A night the judge was not trusted is skipped on both sides: its score says nothing.
 */
export function qualityDrops(trends: readonly QualityTrend[], maxDrop = 0.5): QualityDrop[] {
  const drops: QualityDrop[] = [];
  for (const t of trends) {
    const trusted = t.points.filter((p) => p.trusted);
    if (trusted.length < 2) continue;
    const [before, latest] = [trusted.at(-2)!, trusted.at(-1)!];
    const drop = Math.round((before.score - latest.score) * 100) / 100;
    if (drop > maxDrop) drops.push({ agent: t.agent, from: before.score, to: latest.score, drop });
  }
  return drops;
}

/** The nightly's lines: each agent's last two nights and its gate, then any drop. */
export function formatQualityTrend(trends: readonly QualityTrend[], maxDrop = 0.5): string {
  if (!trends.length) return 'Quality trend: no judged nights recorded yet (aiqa agents judge all --record).';
  const drops = qualityDrops(trends, maxDrop);
  const lines = [
    drops.length
      ? `Quality trend: ${drops.length} agent(s) dropped more than ${maxDrop} since the night before: ${drops.map((d) => `${d.agent} ${d.from} to ${d.to}`).join(', ')}.`
      : `Quality trend: no agent dropped more than ${maxDrop} since the night before.`,
  ];
  for (const t of trends) {
    const last = t.points.slice(-2).map((p) => `${p.score}${p.trusted ? '' : ' (judge not trusted)'}`);
    lines.push(
      `  ${t.agent.padEnd(16)} ${last.join(' -> ')}${t.gate === undefined ? '' : `, gate ${t.gate}`}`,
    );
  }
  return lines.join('\n');
}
