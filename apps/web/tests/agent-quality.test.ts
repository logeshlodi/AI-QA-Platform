// Unit tests for the agent quality charts built from the nightly agents-quality runs.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { StoredRun } from '@aiqa/reporting-engine';
import { TrendChart } from '@aiqa/dashboard';
import { describe, expect, it } from 'vitest';
import { agentQualityCharts } from '../src/lib/agent-quality';

const night = (day: number, score: number, trusted = true): StoredRun => ({
  run: {
    id: `q${day}`,
    suite: 'agents-quality',
    startedAt: `2026-12-${day}T03:30:00Z`,
    finishedAt: `2026-12-${day}T03:30:00Z`,
    environment: 'laptop',
  },
  results: [
    {
      runId: `q${day}`,
      testId: 'planner:gate',
      retry: 0,
      title: 'planner › quality gate',
      file: 'agents-quality/planner',
      project: 'm',
      status: 'passed',
      durationMs: 0,
      errorMessage: trusted ? undefined : 'the judge did not tell the good sample from the poor one',
      metrics: { quality_score: score },
    },
  ],
});

describe('agentQualityCharts', () => {
  it("charts each agent's trusted nights with its gate", () => {
    const [chart] = agentQualityCharts([night(15, 4), night(16, 2, false), night(17, 3.8)]);
    expect(chart).toMatchObject({ agent: 'planner', gate: expect.any(Number) });
    expect(chart!.points).toEqual([
      { label: '15 Dec 03:30', value: 4 },
      { label: '17 Dec 03:30', value: 3.8 },
    ]);
  });

  it('draws the gate as a labelled dashed line on the chart', () => {
    const html = renderToStaticMarkup(
      createElement(TrendChart, {
        title: 'planner',
        points: [{ label: 'a', value: 4 }],
        min: 1,
        max: 5,
        gate: 3.5,
      }),
    );
    expect(html).toContain('class="aiqa-chart__gate"');
    expect(html).toContain('gate 3.5');
    expect(html).toContain('Latest 4 (a), gate 3.5');
  });
});
