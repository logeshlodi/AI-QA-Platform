import type { StoredRun } from '@aiqa/reporting-engine';
import { describe, expect, it } from 'vitest';
import { formatQualityTrend, QUALITY_EVALS, qualityDrops, qualityTrends } from '../src';

/** One judged night: each agent's gate result with its mean score; `untrusted` agents failed calibration. */
function night(
  day: number,
  scores: Record<string, number>,
  untrusted: string[] = [],
  suite = 'agents-quality',
): StoredRun {
  const id = `judged-${day}`;
  const startedAt = `2026-12-${String(day).padStart(2, '0')}T03:30:00.000Z`;
  return {
    run: { id, suite, startedAt, finishedAt: startedAt, environment: 'laptop' },
    results: Object.entries(scores).map(([agent, score]) => ({
      runId: id,
      testId: `${agent}:gate`,
      retry: 0,
      title: `${agent} › quality gate`,
      file: `agents-quality/${agent}`,
      project: 'ollama:qwen2.5-coder:7b',
      status: 'passed' as const,
      durationMs: 0,
      errorMessage: untrusted.includes(agent)
        ? 'the judge did not tell the good sample from the poor one'
        : undefined,
      metrics: { quality_score: score },
    })),
  };
}

const reporterGate = QUALITY_EVALS.find((q) => q.agent === 'run-reporter')!.gate;

describe('qualityTrends', () => {
  it("collects each agent's judged nights in order, with its gate", () => {
    const trends = qualityTrends([
      night(16, { 'run-reporter': 4.2, planner: 3.9 }),
      night(15, { 'run-reporter': 4 }),
    ]);
    expect(trends.map((t) => t.agent)).toEqual(['planner', 'run-reporter']);
    expect(trends[1]).toEqual({
      agent: 'run-reporter',
      gate: reporterGate,
      points: [
        { at: '2026-12-15T03:30:00.000Z', score: 4, trusted: true },
        { at: '2026-12-16T03:30:00.000Z', score: 4.2, trusted: true },
      ],
    });
  });

  it('reads only the judged suite, and keeps the last nights asked for', () => {
    const runs = [
      night(14, { planner: 3 }),
      night(15, { planner: 4 }),
      night(16, { planner: 1 }, [], 'agents'),
    ];
    expect(qualityTrends(runs, 1)[0]!.points.map((p) => p.score)).toEqual([4]);
  });
});

describe('qualityDrops', () => {
  it('flags a fall of more than 0.5 since the night before', () => {
    const trends = qualityTrends([
      night(15, { planner: 4.3, bug: 4 }),
      night(16, { planner: 3.6, bug: 3.6 }),
    ]);
    expect(qualityDrops(trends)).toEqual([{ agent: 'planner', from: 4.3, to: 3.6, drop: 0.7 }]);
    expect(formatQualityTrend(trends)).toMatch(
      /^Quality trend: 1 agent\(s\) dropped more than 0\.5 since the night before: planner 4\.3 to 3\.6\./,
    );
  });

  it('skips a night the judge was not trusted, on either side', () => {
    const trends = qualityTrends([
      night(14, { planner: 4.3 }),
      night(15, { planner: 2 }, ['planner']),
      night(16, { planner: 4.1 }),
    ]);
    expect(qualityDrops(trends)).toEqual([]);
    expect(formatQualityTrend(trends)).toContain('planner          2 (judge not trusted) -> 4.1');
  });

  it('needs two trusted nights, and says when there are none', () => {
    expect(qualityDrops(qualityTrends([night(16, { planner: 1 })]))).toEqual([]);
    expect(formatQualityTrend([])).toMatch(/no judged nights recorded yet/);
  });
});
