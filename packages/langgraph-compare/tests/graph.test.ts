// The LangGraph.js version of the failure-to-bug workflow must do the same job as our runtime's, or
// the comparison in ADR 0021 means nothing. These tests run both on the same scripted models and
// check they end the same way: the same verdicts, tool calls, steps and tokens, the same budget stop,
// the same fallback when the model fails, and LangGraph's own extra: carrying on after a crash.
import {
  type AgentRunRecord,
  FAILURE_TO_BUG_TASKS,
  type FailureToBugTask,
  type ModelChoice,
  type RunLog,
  runFailureToBugTask,
  scoreTask,
} from '@aiqa/ai-agents';
import { MemorySaver } from '@langchain/langgraph';
import { MockLanguageModelV4 } from 'ai/test';
import { describe, expect, it } from 'vitest';
import { buildFailureToBugGraph, oracleModel, oracleTurns, runFailureToBugTaskOnLangGraph } from '../src';

const usage = {
  inputTokens: { total: 10, noCache: 10, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 5, text: 5, reasoning: undefined },
};

/** A model that always asks for the same tool, to hit the budget, or always throws. */
function stubbornModel(kind: 'calls' | 'fails'): ModelChoice {
  let i = 0;
  const model = new MockLanguageModelV4({
    doGenerate: async () => {
      if (kind === 'fails') throw new Error('connection refused');
      i++;
      return {
        content: [{ type: 'tool-call', toolCallId: `c${i}`, toolName: 'run_failures', input: '{}' }],
        finishReason: { unified: 'tool-calls', raw: undefined },
        usage,
        warnings: [],
      };
    },
  });
  return { model, label: 'stub' };
}

const task = (id: string): FailureToBugTask => FAILURE_TO_BUG_TASKS.find((t) => t.id === id)!;

/** A score with its minutes set aside: they differ by milliseconds from run to run. */
const comparable = (t: FailureToBugTask, run: Parameters<typeof scoreTask>[1]) => ({
  ...scoreTask(t, run),
  minutes: 0,
});

describe('the failure-to-bug workflow on LangGraph.js', () => {
  it('has a node for the start, each model round, each tool round and the bug report', () => {
    const graph = buildFailureToBugGraph({
      model: { label: 'off' },
      log: { write: () => {}, read: () => [] },
    });
    const nodes = Object.keys(graph.getGraph().nodes).sort((a, b) => a.localeCompare(b));
    expect(nodes).toEqual(['__end__', '__start__', 'bug', 'start', 'think', 'tools']);
  });

  it.each(FAILURE_TO_BUG_TASKS.map((t) => [t.id, t] as const))(
    'ends %s exactly as our runtime does, with the same model',
    async (_id, t) => {
      const ours = await runFailureToBugTask(t, { model: oracleModel(t) });
      const theirs = await runFailureToBugTaskOnLangGraph(t, { model: oracleModel(t) });
      expect(comparable(t, theirs)).toEqual(comparable(t, ours));
      expect(scoreTask(t, theirs).success).toBe(true);
    },
  );

  it('writes the same run-log lines: one for Triage, one more for the bug report', async () => {
    const t = task('orders-500');
    const theirs = await runFailureToBugTaskOnLangGraph(t, { model: oracleModel(t) });
    expect(theirs.records.map((r) => [r.agent, r.source, r.prompt, r.steps])).toEqual([
      ['triage', 'model', 'triage@2', 2],
      ['bug', 'model', 'bug@1', 1],
    ]);
    expect(theirs.records[0]!.toolCalls.map((c) => [c.tool, c.status])).toEqual([['test_history', 'ok']]);
  });

  it('stops a model that keeps calling tools at the same budget as our runtime', async () => {
    const t = task('history-flips');
    const ours = await runFailureToBugTask(t, { model: stubbornModel('calls') });
    const theirs = await runFailureToBugTaskOnLangGraph(t, { model: stubbornModel('calls') });
    expect(theirs.label).toBe('unknown');
    expect(ours.label).toBe('unknown');
    // Two calls run, the next two are refused as over budget, then the model is given up on.
    expect(theirs.records[0]!.toolCalls.map((c) => c.status)).toEqual([
      'ok',
      'ok',
      'over-budget',
      'over-budget',
    ]);
    expect(theirs.records[0]!.fallbackReason).toBe('the model kept calling tools past its budget');
  });

  it('falls back to "unknown" with the reason when the model fails, as our runtime does', async () => {
    const t = task('connection-refused');
    const ours = await runFailureToBugTask(t, { model: stubbornModel('fails') });
    const theirs = await runFailureToBugTaskOnLangGraph(t, { model: stubbornModel('fails') });
    expect([theirs.label, ours.label]).toEqual(['unknown', 'unknown']);
    expect(theirs.records[0]!.fallbackReason).toBe(ours.records[0]!.fallbackReason);
  });

  it('carries on from the bug report after a crash, without asking Triage again', async () => {
    const t = task('login-disabled');
    const checkpointer = new MemorySaver();
    // A run log that fails on the bug agent's line stands in for a crash inside the last node.
    const crashing: RunLog = {
      write: (r: AgentRunRecord) => {
        if (r.agent === 'bug') throw new Error('disk full');
      },
      read: () => [],
    };
    const first = oracleModel(t);
    await expect(
      runFailureToBugTaskOnLangGraph(t, { model: first, log: crashing, checkpointer, threadId: 'crash-1' }),
    ).rejects.toThrow('disk full');
    expect(first.calls()).toBe(3);

    // The second process: a model that only knows the bug report, the same checkpointer and thread.
    const resumed = await runFailureToBugTaskOnLangGraph(t, {
      model: { label: 'oracle', model: bugOnly(t) },
      checkpointer,
      threadId: 'crash-1',
    });
    expect(resumed.label).toBe('product');
    expect(resumed.severity).toBe('blocker');
    expect(resumed.records.map((r) => r.agent)).toEqual(['bug']);
  });
});

/** Only the oracle's bug report: a model that would give a wrong verdict if Triage were asked again. */
function bugOnly(t: FailureToBugTask) {
  const report = oracleTurns(t).at(-1)!;
  return new MockLanguageModelV4({
    doGenerate: async () => ({
      content: [{ type: 'text', text: JSON.stringify('answer' in report ? report.answer : {}) }],
      finishReason: { unified: 'stop', raw: undefined },
      usage,
      warnings: [],
    }),
  });
}
