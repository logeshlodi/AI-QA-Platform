// Agent evals that score the whole task (Phase 11, Sprint A6). The per-agent evals in index.ts ask
// "did this one agent pick the right label?". These ask what a person cares about: did the job get
// done from the first input to the last output, how well did the agents use their tools on the way,
// and what did it cost in model round trips, tokens and minutes.
//
// The task here is the one the platform runs most: a failed test in, Triage's verdict, and a bug
// report when (and only when) the failure is the product's. It is also the workflow the LangGraph.js
// comparison runs, so both runtimes are scored by the same cases and the same maths. Triage runs with
// its rules switched off, so the model does the work and its tool calls are measured; the rules path
// is measured on its own by the Triage eval.
import { bugInputOf, reportBug, type BugSeverity } from '../bug/agent';
import type { AgentRunRecord, RunLog, ToolCallRecord } from '../log';
import type { ModelChoice } from '../model';
import { triage } from '../triage/agent';
import { TRIAGE_CASES } from '../triage/cases';
import type { TriageContext, TriageLabel } from '../triage/context';

/** Share of tasks that must end right for the nightly to pass, the same bar as the Triage eval's. */
export const AGENT_TASK_GATE = 0.8;

/** One labelled task: a failure in, the verdict and the bug report (if any) a person expects out. */
export interface FailureToBugTask {
  id: string;
  input: TriageContext;
  expected: {
    label: TriageLabel;
    /** Only for a product failure: the severity a person would give the bug report. */
    severity?: BugSeverity;
  };
  /** Why this answer, in a person's words. */
  note: string;
}

/**
 * What one task produced, whichever runtime ran it: the verdict, the bug report's severity (absent
 * when no report was written), and every run-log line the agents wrote on the way.
 */
export interface TaskRun {
  label: TriageLabel | 'unknown';
  severity?: BugSeverity;
  records: readonly AgentRunRecord[];
  durationMs: number;
}

/** One task, scored. */
export interface TaskScore {
  id: string;
  /** The verdict was right, and a bug report was written exactly when it should be, at the right severity. */
  success: boolean;
  /**
   * Share of the tool calls that were right: they ran without an error, were not refused or over
   * budget, and did not repeat an earlier call with the same input. 1 when no tool was called.
   */
  toolAccuracy: number;
  toolCalls: number;
  /** Model round trips over the whole task: one per tool round plus one per answer. */
  steps: number;
  tokens: number;
  minutes: number;
  /** Where the answers came from: "model", "rules" or "model+rules". */
  source: string;
  /** One sentence on why it failed, or "done". */
  reason: string;
}

export interface TaskEvalSummary {
  total: number;
  succeeded: number;
  successRate: number;
  /** Mean tool-call accuracy over the tasks that called a tool; 1 when none did. */
  toolAccuracy: number;
  stepsPerTask: number;
  tokensPerTask: number;
  minutesPerTask: number;
  gate: number;
  passed: boolean;
}

const round = (n: number, places = 2): number => Math.round(n * 10 ** places) / 10 ** places;

/** Six product failures, two test problems, two flaky tests and two environment problems. */
const PICKED: { id: string; severity?: BugSeverity; note: string }[] = [
  { id: 'orders-500', severity: 'blocker', note: 'A valid order cannot be placed.' },
  { id: 'login-disabled', severity: 'blocker', note: 'Nobody can sign in.' },
  {
    id: 'confirmation-text',
    severity: 'major',
    note: 'The order goes through; the page says the wrong thing.',
  },
  { id: 'sort-order', severity: 'major', note: 'Sorting answers with the wrong order.' },
  { id: 'item-count', severity: 'major', note: 'A product is missing from the catalogue.' },
  { id: 'visual-diff', severity: 'minor', note: 'Only how the login form looks changed.' },
  { id: 'checkout-button-gone', note: 'A stale locator: no bug for the app team.' },
  { id: 'strict-mode', note: 'The locator matches two buttons: no bug.' },
  { id: 'history-flips', note: 'Green and red with no change: no bug.' },
  { id: 'retry-pass-click', note: 'Passed on the retry: no bug.' },
  { id: 'mass-goto-timeout', note: 'A third of the suite timed out together: no bug.' },
  { id: 'connection-refused', note: 'The site did not answer: no bug.' },
];

/**
 * Twelve tasks built from the Triage eval's labelled failures, so a label is decided in one place.
 * The severities are a person's judgement, like the labels: change the label, not the agent.
 */
export const FAILURE_TO_BUG_TASKS: readonly FailureToBugTask[] = PICKED.map(({ id, severity, note }) => {
  const c = TRIAGE_CASES.find((t) => t.id === id);
  if (!c) throw new Error(`Triage case "${id}" is gone; update FAILURE_TO_BUG_TASKS.`);
  return { id, input: c.input, expected: { label: c.expected, ...(severity ? { severity } : {}) }, note };
});

/** Right calls over all calls; a repeat counts once, so an agent that loops is marked down. */
export function toolCallAccuracy(calls: readonly ToolCallRecord[]): number {
  if (!calls.length) return 1;
  const seen = new Set<string>();
  let right = 0;
  for (const c of calls) {
    const key = `${c.tool}:${JSON.stringify(c.input ?? null)}`;
    if (c.status === 'ok' && !seen.has(key)) right++;
    seen.add(key);
  }
  return right / calls.length;
}

/** Scores one task's run against its labels. Pure, so any runtime's run can be scored the same way. */
export function scoreTask(task: FailureToBugTask, run: TaskRun): TaskScore {
  const calls = run.records.flatMap((r) => r.toolCalls ?? []);
  const sources = [...new Set(run.records.map((r) => r.source))].sort((a, b) => a.localeCompare(b));
  const base = {
    id: task.id,
    toolAccuracy: round(toolCallAccuracy(calls)),
    toolCalls: calls.length,
    steps: run.records.reduce((n, r) => n + (r.steps ?? 0), 0),
    tokens: run.records.reduce((n, r) => n + (r.tokens?.input ?? 0) + (r.tokens?.output ?? 0), 0),
    minutes: round(run.durationMs / 60_000),
    source: sources.join('+') || 'none',
  };
  const fail = (reason: string): TaskScore => ({ ...base, success: false, reason });
  if (run.label !== task.expected.label)
    return fail(`Triage said ${run.label}; a person said ${task.expected.label}.`);
  if (!task.expected.severity)
    return run.severity
      ? fail('A bug report was written for a failure that is not a product bug.')
      : {
          ...base,
          success: true,
          reason: 'done',
        };
  if (!run.severity) return fail('No bug report was written for a product failure.');
  if (run.severity !== task.expected.severity)
    return fail(`The bug report says ${run.severity}; a person said ${task.expected.severity}.`);
  return { ...base, success: true, reason: 'done' };
}

/** Keeps every line an agent writes during one task, and passes it on to the real log. */
export class CollectingLog implements RunLog {
  records: AgentRunRecord[] = [];
  constructor(private readonly inner?: RunLog) {}
  write(record: AgentRunRecord): void {
    this.records.push(record);
    this.inner?.write(record);
  }
  read(limit?: number): AgentRunRecord[] {
    return this.inner?.read(limit) ?? [];
  }
}

export interface TaskEvalOptions {
  model: ModelChoice;
  log?: RunLog;
  timeoutMs?: number;
}

/**
 * Runs one task with this repository's own runtime, as `aiqa agents bug` does for a person: Triage
 * (rules off, model and tools on), then the bug agent only for a product verdict.
 */
export async function runFailureToBugTask(
  task: FailureToBugTask,
  options: TaskEvalOptions,
): Promise<TaskRun> {
  const log = new CollectingLog(options.log);
  const began = Date.now();
  const agentOptions = { model: options.model, log, timeoutMs: options.timeoutMs };
  const verdict = await triage(task.input, { ...agentOptions, skipRules: true });
  const input = bugInputOf(task.input, verdict);
  const report = input ? await reportBug(input, agentOptions) : undefined;
  return {
    label: verdict.label,
    ...(report ? { severity: report.severity } : {}),
    records: log.records,
    durationMs: Date.now() - began,
  };
}

export function summariseTaskEval(scores: readonly TaskScore[], gate = AGENT_TASK_GATE): TaskEvalSummary {
  const total = scores.length;
  const succeeded = scores.filter((s) => s.success).length;
  const withTools = scores.filter((s) => s.toolCalls > 0);
  const mean = (pick: (s: TaskScore) => number, of: readonly TaskScore[] = scores) =>
    of.length ? round(of.reduce((n, s) => n + pick(s), 0) / of.length) : 0;
  const successRate = total ? succeeded / total : 0;
  return {
    total,
    succeeded,
    successRate: round(successRate),
    toolAccuracy: withTools.length ? mean((s) => s.toolAccuracy, withTools) : 1,
    stepsPerTask: mean((s) => s.steps),
    tokensPerTask: Math.round(mean((s) => s.tokens)),
    minutesPerTask: mean((s) => s.minutes),
    gate,
    passed: total > 0 && successRate >= gate,
  };
}

/** The summary first, then one line per task that did not end right. */
export function formatTaskEval(summary: TaskEvalSummary, scores: readonly TaskScore[]): string {
  const pct = (n: number) => `${Math.round(n * 100)}%`;
  const lines = [
    `tasks: ${summary.succeeded} of ${summary.total} failures ended right (${pct(summary.successRate)}), gate ${pct(summary.gate)} ${summary.passed ? 'passed' : 'NOT reached'}`,
    `  tool-call accuracy ${pct(summary.toolAccuracy)}, ${summary.stepsPerTask} steps, ${summary.tokensPerTask} tokens and ${summary.minutesPerTask} minutes per task`,
  ];
  const wrong = scores.filter((s) => !s.success);
  if (wrong.length) {
    lines.push('', '  Did not end right:');
    for (const s of wrong) lines.push(`    ${s.id.padEnd(22)} ${s.reason}`);
  }
  return lines.join('\n');
}
