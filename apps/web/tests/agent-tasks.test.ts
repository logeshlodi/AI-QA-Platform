import { describe, expect, it } from 'vitest';
import type { StoredRun } from '@aiqa/reporting-engine';
import { agentTaskTrends } from '../src/lib/agent-tasks';

// The agents page's charts (Phase 11, Sprint A6): only recorded task evals become points, oldest
// first, and a run of another agent eval leaves the charts alone.

function run(id: string, suite: string, startedAt: string, metrics?: Record<string, number>): StoredRun {
  return {
    run: { id, suite, pipeline: 'local', startedAt, finishedAt: startedAt, environment: 'model' },
    results: metrics
      ? [
          {
            runId: id,
            testId: 'task:summary',
            retry: 0,
            title: 'task › summary',
            file: 'agents/tasks',
            project: 'model',
            status: 'passed',
            durationMs: 1,
            metrics,
          },
        ]
      : [],
  };
}

const metrics = (success: number) => ({
  success_pct: success,
  tool_accuracy_pct: 90,
  steps_per_task: 2.5,
  minutes_per_task: 0.4,
});

describe('agentTaskTrends', () => {
  it('is empty when no task eval was recorded', () => {
    const t = agentTaskTrends([
      run('a', 'agents', '2026-12-16T01:00:00Z'),
      run('b', 'ui', '2026-12-16T02:00:00Z'),
    ]);
    expect(t.success).toEqual([]);
    expect(t.minutes).toEqual([]);
  });

  it('turns each recorded summary into one point per chart, oldest first', () => {
    const t = agentTaskTrends([
      run('new', 'agents', '2026-12-16T02:00:00Z', metrics(92)),
      run('old', 'agents', '2026-12-15T02:00:00Z', metrics(75)),
      run('other', 'ui', '2026-12-15T03:00:00Z', metrics(10)),
    ]);
    expect(t.success).toEqual([
      { label: '15 Dec 02:00', value: 75 },
      { label: '16 Dec 02:00', value: 92 },
    ]);
    expect(t.toolAccuracy.map((p) => p.value)).toEqual([90, 90]);
    expect(t.steps.map((p) => p.value)).toEqual([2.5, 2.5]);
  });

  it('keeps only the last runs asked for', () => {
    const runs = [1, 2, 3].map((d) => run(`r${d}`, 'agents', `2026-12-1${d}T00:00:00Z`, metrics(d * 10)));
    expect(agentTaskTrends(runs, 2).success.map((p) => p.value)).toEqual([20, 30]);
  });
});
