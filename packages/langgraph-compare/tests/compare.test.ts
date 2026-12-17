// The comparison's own arithmetic: both runtimes on the same model, a difference reported when one
// ends a task differently, and a table the ADR can take as it is.
import { FAILURE_TO_BUG_TASKS } from '@aiqa/ai-agents';
import { describe, expect, it } from 'vitest';
import { compareRuntimes, formatComparison, oracleModel } from '../src';

describe('compareRuntimes', () => {
  it('scores both runtimes on every task and finds no difference with the oracle', async () => {
    const comparison = await compareRuntimes((task) => oracleModel(task));
    expect(comparison.results.map((r) => [r.runtime, r.summary.succeeded, r.summary.total])).toEqual([
      ['ours', 12, 12],
      ['langgraph', 12, 12],
    ]);
    expect(comparison.differences).toEqual([]);
    expect(formatComparison(comparison, 'oracle')).toContain('Both runtimes ended every task the same way.');
  });

  it('names a task that one runtime ended differently, and counts a crash as not done', async () => {
    const task = FAILURE_TO_BUG_TASKS[0]!;
    // LangGraph gets no model at all, so its Triage gives up; ours gets the right answers.
    const comparison = await compareRuntimes(
      (t, runtime) => (runtime === 'ours' ? oracleModel(t) : { label: 'off' }),
      [task],
    );
    expect(comparison.differences).toHaveLength(1);
    expect(comparison.differences[0]).toContain(`${task.id}: ours done; LangGraph Triage said unknown`);
    const table = formatComparison(comparison, 'mixed');
    expect(table).toContain('| Our runtime | 1 of 1 |');
    expect(table).toContain('| LangGraph.js | 0 of 1 |');
  });
});
