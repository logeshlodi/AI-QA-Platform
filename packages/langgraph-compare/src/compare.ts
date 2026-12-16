// Runs the twelve failure-to-bug tasks on both runtimes and puts the results side by side: how many
// ended right, tool-call accuracy, steps, tokens, and the time each runtime added. The model is the
// same object for both, so the scores answer "does the runtime change the outcome?" and the time
// answers "what does the runtime cost?". The numbers in ADR 0021 come from this.
import {
  FAILURE_TO_BUG_TASKS,
  type FailureToBugTask,
  type ModelChoice,
  runFailureToBugTask,
  scoreTask,
  summariseTaskEval,
  type TaskEvalSummary,
  type TaskRun,
  type TaskScore,
} from '@aiqa/ai-agents';
import { runFailureToBugTaskOnLangGraph } from './graph';

export const RUNTIMES = ['ours', 'langgraph'] as const;
export type RuntimeName = (typeof RUNTIMES)[number];

export interface RuntimeResult {
  runtime: RuntimeName;
  summary: TaskEvalSummary;
  scores: TaskScore[];
  /** Mean wall time per task in milliseconds, model time included. */
  msPerTask: number;
}

export interface Comparison {
  results: RuntimeResult[];
  /** Tasks where the two runtimes ended differently (success, label path or tool use). */
  differences: string[];
}

type Runner = (task: FailureToBugTask, options: { model: ModelChoice }) => Promise<TaskRun>;

const RUNNERS: Record<RuntimeName, Runner> = {
  ours: runFailureToBugTask,
  langgraph: runFailureToBugTaskOnLangGraph,
};

/** A task that throws still counts, as not done, so one bad task cannot hide the rest. */
function failed(task: FailureToBugTask, error: unknown): TaskScore {
  return {
    id: task.id,
    success: false,
    toolAccuracy: 0,
    toolCalls: 0,
    steps: 0,
    tokens: 0,
    minutes: 0,
    source: 'none',
    reason: `Stopped with an error: ${(error as Error).message.split('\n')[0]}`,
  };
}

/**
 * Runs every task on both runtimes. `modelFor` gives a fresh model per task and runtime, so a
 * scripted model starts its script again and a real one is the same model both times. Runtimes take
 * turns task by task, so a model that warms up or slows down affects both alike.
 */
export async function compareRuntimes(
  modelFor: (task: FailureToBugTask, runtime: RuntimeName) => ModelChoice,
  tasks: readonly FailureToBugTask[] = FAILURE_TO_BUG_TASKS,
): Promise<Comparison> {
  const scores: Record<RuntimeName, TaskScore[]> = { ours: [], langgraph: [] };
  const ms: Record<RuntimeName, number> = { ours: 0, langgraph: 0 };
  for (const task of tasks) {
    for (const runtime of RUNTIMES) {
      const began = performance.now();
      try {
        const run = await RUNNERS[runtime](task, { model: modelFor(task, runtime) });
        scores[runtime].push(scoreTask(task, run));
      } catch (error) {
        scores[runtime].push(failed(task, error));
      }
      ms[runtime] += performance.now() - began;
    }
  }
  const differences = tasks.flatMap((task, i) => {
    const a = scores.ours[i]!;
    const b = scores.langgraph[i]!;
    const same =
      a.success === b.success && a.toolCalls === b.toolCalls && a.steps === b.steps && a.tokens === b.tokens;
    return same ? [] : [`${task.id}: ours ${a.reason}; LangGraph ${b.reason}`];
  });
  return {
    results: RUNTIMES.map((runtime) => ({
      runtime,
      summary: summariseTaskEval(scores[runtime]),
      scores: scores[runtime],
      msPerTask: tasks.length ? Math.round((ms[runtime] / tasks.length) * 10) / 10 : 0,
    })),
    differences,
  };
}

const NAMES: Record<RuntimeName, string> = { ours: 'Our runtime', langgraph: 'LangGraph.js' };

/** The comparison as a Markdown table, ready for the ADR, then any task that ended differently. */
export function formatComparison(comparison: Comparison, modelLabel: string): string {
  const pct = (n: number) => `${Math.round(n * 100)}%`;
  const lines = [
    `Failure to bug report, ${comparison.results[0]?.summary.total ?? 0} tasks, model ${modelLabel}`,
    '',
    '| Runtime | Ended right | Tool-call accuracy | Steps per task | Tokens per task | Time per task |',
    '| ------- | ----------- | ------------------ | -------------- | --------------- | ------------- |',
    ...comparison.results.map(
      (r) =>
        `| ${NAMES[r.runtime]} | ${r.summary.succeeded} of ${r.summary.total} | ${pct(r.summary.toolAccuracy)} | ${r.summary.stepsPerTask} | ${r.summary.tokensPerTask} | ${r.msPerTask} ms |`,
    ),
  ];
  lines.push(
    '',
    comparison.differences.length
      ? `Ended differently:\n${comparison.differences.map((d) => `  ${d}`).join('\n')}`
      : 'Both runtimes ended every task the same way.',
  );
  return lines.join('\n');
}
