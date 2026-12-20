// The agents page's judged-quality charts (Phase 12, Sprint I7): each agent's judged score per night,
// read back from the runs `aiqa agents judge all --record` saves, with the agent's gate as a line.
import type { TrendPoint } from '@aiqa/dashboard';
import { qualityTrends } from '@aiqa/ai-agents';
import type { StoredRun } from '@aiqa/reporting-engine';
import { shortLabel } from './labels';

export interface AgentQualityChart {
  agent: string;
  gate?: number;
  points: TrendPoint[];
}

/** One chart per judged agent; nights the judge was not trusted are left out, since they prove nothing. */
export function agentQualityCharts(runs: readonly StoredRun[], nights = 20): AgentQualityChart[] {
  return qualityTrends(runs, nights).map((t) => ({
    agent: t.agent,
    gate: t.gate,
    points: t.points.filter((p) => p.trusted).map((p) => ({ label: shortLabel(p.at), value: p.score })),
  }));
}
