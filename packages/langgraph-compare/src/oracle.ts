// A model that plays the right answers for one task, so the two runtimes can be compared on any
// machine, CI included, with no model installed. It looks at the failure's history once, gives the
// label a person gave, and, for a product failure, writes a bug report at the person's severity.
// Both runtimes ask it the same questions in the same order, so any difference in the scores is the
// runtime's own: a lost tool result, a step counted twice, a hand-off that did not happen.
import type { FailureToBugTask, ModelChoice } from '@aiqa/ai-agents';
import { MockLanguageModelV4 } from 'ai/test';

/** Ten tokens in and five out per call, the same as the agents package's scripted test model. */
const usage = {
  inputTokens: { total: 10, noCache: 10, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 5, text: 5, reasoning: undefined },
};

/** One scripted reply: ask for a tool, or answer with this JSON. */
export type OracleTurn = { call: string } | { answer: unknown };

/** The script: one look at the history, the verdict, then the bug report when there should be one. */
export function oracleTurns(task: FailureToBugTask): OracleTurn[] {
  const turns: OracleTurn[] = [
    { call: 'test_history' },
    {
      answer: {
        label: task.expected.label,
        confidence: 'high',
        reason: `The failure reads as ${task.expected.label}: ${task.note}`,
        evidence: [task.note],
      },
    },
  ];
  if (task.expected.severity)
    turns.push({
      answer: {
        // Words only from the task itself: the bug agent rejects numbers or addresses the run lacks.
        title: `Bug found by the test ${task.id}`,
        severity: task.expected.severity,
        summary: `The test ${task.id} failed because the application misbehaved. ${task.note}`,
        steps: ['Open the page the test opens', 'Repeat the action that failed'],
        expected: 'The application does what the test expects.',
        actual: 'The application did something else.',
      },
    });
  return turns;
}

/** The oracle as a ModelChoice, the shape every agent takes. `calls()` says how often it was asked. */
export function oracleModel(task: FailureToBugTask): ModelChoice & { calls: () => number } {
  const turns = oracleTurns(task);
  let i = 0;
  const model = new MockLanguageModelV4({
    doGenerate: async () => {
      // Past the end of the script the last answer repeats, as a model asked again would answer again.
      const turn = turns[Math.min(i++, turns.length - 1)]!;
      if ('call' in turn)
        return {
          content: [{ type: 'tool-call', toolCallId: `c${i}`, toolName: turn.call, input: '{}' }],
          finishReason: { unified: 'tool-calls', raw: undefined },
          usage,
          warnings: [],
        };
      return {
        content: [{ type: 'text', text: JSON.stringify(turn.answer) }],
        finishReason: { unified: 'stop', raw: undefined },
        usage,
        warnings: [],
      };
    },
  });
  return { model, label: 'oracle', calls: () => i };
}
