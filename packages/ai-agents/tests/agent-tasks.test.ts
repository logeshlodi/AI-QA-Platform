// Whole-task agent evals (Phase 11, Sprint A6): the twelve failure-to-bug-report tasks, the scoring
// maths, and one run of each kind of task through the real agents with a scripted model, offline.
import { describe, expect, it } from 'vitest';
import {
  AGENT_TASK_GATE,
  bugByRules,
  bugInputOf,
  CollectingLog,
  FAILURE_TO_BUG_TASKS,
  formatTaskEval,
  MemoryRunLog,
  runFailureToBugTask,
  scoreTask,
  summariseTaskEval,
  toolCallAccuracy,
  TRIAGE_CASES,
  type AgentRunRecord,
  type FailureToBugTask,
  type TaskScore,
  type ToolCallRecord,
  type TriageVerdict,
} from '../src';
import { scriptedModel } from './mock';

const task = (id: string): FailureToBugTask => FAILURE_TO_BUG_TASKS.find((t) => t.id === id)!;

const call = (
  tool: string,
  status: ToolCallRecord['status'] = 'ok',
  input: unknown = {},
): ToolCallRecord => ({
  tool,
  input,
  status,
  durationMs: 1,
});

const record = (fields: Partial<AgentRunRecord>): AgentRunRecord => ({
  id: 'r',
  agent: 'triage',
  startedAt: '2026-12-16T00:00:00.000Z',
  durationMs: 10,
  model: 'scripted',
  source: 'model',
  input: {},
  output: {},
  toolCalls: [],
  ...fields,
});

const verdict = (label: string) => ({
  label,
  confidence: 'high',
  reason: 'The run data shows it.',
  evidence: ['from the run data'],
});

describe('the failure to bug report tasks', () => {
  it('has twelve tasks with unique ids, each built from a labelled Triage case', () => {
    expect(FAILURE_TO_BUG_TASKS).toHaveLength(12);
    expect(new Set(FAILURE_TO_BUG_TASKS.map((t) => t.id)).size).toBe(12);
    for (const t of FAILURE_TO_BUG_TASKS) {
      const source = TRIAGE_CASES.find((c) => c.id === t.id)!;
      expect(t.expected.label, t.id).toBe(source.expected);
      expect(t.note.length, t.id).toBeGreaterThan(10);
    }
  });

  it('gives a severity to every product failure and to nothing else', () => {
    for (const t of FAILURE_TO_BUG_TASKS)
      expect(Boolean(t.expected.severity), t.id).toBe(t.expected.label === 'product');
    const labels = FAILURE_TO_BUG_TASKS.map((t) => t.expected.label);
    expect(labels.filter((l) => l === 'product')).toHaveLength(6);
    for (const other of ['test', 'flaky', 'environment'] as const)
      expect(labels.filter((l) => l === other)).toHaveLength(2);
  });
});

describe('tool-call accuracy', () => {
  it('is 1 when no tool was called', () => {
    expect(toolCallAccuracy([])).toBe(1);
  });

  it('counts errors, refusals, over-budget calls and repeats as wrong', () => {
    expect(toolCallAccuracy([call('test_history'), call('run_failures')])).toBe(1);
    expect(toolCallAccuracy([call('test_history'), call('test_history')])).toBe(0.5);
    expect(toolCallAccuracy([call('test_history'), call('run_failures', 'error')])).toBe(0.5);
    expect(toolCallAccuracy([call('a', 'denied'), call('b', 'over-budget')])).toBe(0);
  });

  it('treats the same tool with a different input as a new call', () => {
    expect(
      toolCallAccuracy([call('retrieve', 'ok', { q: 'one' }), call('retrieve', 'ok', { q: 'two' })]),
    ).toBe(1);
  });
});

describe('scoring one task', () => {
  const records = [
    record({ toolCalls: [call('test_history')], steps: 2, tokens: { input: 100, output: 20 } }),
    record({ agent: 'bug', steps: 1, tokens: { input: 50, output: 30 } }),
  ];

  it('passes a product failure with a report at the right severity and adds up the cost', () => {
    const s = scoreTask(task('orders-500'), {
      label: 'product',
      severity: 'blocker',
      records,
      durationMs: 90_000,
    });
    expect(s).toMatchObject({
      success: true,
      reason: 'done',
      toolCalls: 1,
      toolAccuracy: 1,
      steps: 3,
      tokens: 200,
      minutes: 1.5,
      source: 'model',
    });
  });

  it('fails a wrong verdict, a missing report and a wrong severity, each with its reason', () => {
    const t = task('orders-500');
    expect(scoreTask(t, { label: 'test', records, durationMs: 1 }).reason).toBe(
      'Triage said test; a person said product.',
    );
    expect(scoreTask(t, { label: 'product', records, durationMs: 1 }).reason).toMatch(/No bug report/);
    expect(scoreTask(t, { label: 'product', severity: 'minor', records, durationMs: 1 }).reason).toBe(
      'The bug report says minor; a person said blocker.',
    );
  });

  it('fails a bug report written for a failure that is not the product’s', () => {
    const s = scoreTask(task('strict-mode'), { label: 'test', severity: 'major', records, durationMs: 1 });
    expect(s.success).toBe(false);
    expect(s.reason).toMatch(/not a product bug/);
  });

  it('names a mix of model and rules answers', () => {
    const mixed = [record({}), record({ agent: 'bug', source: 'rules' })];
    expect(scoreTask(task('strict-mode'), { label: 'test', records: mixed, durationMs: 1 }).source).toBe(
      'model+rules',
    );
  });
});

describe('the summary', () => {
  const score = (success: boolean, fields: Partial<TaskScore> = {}): TaskScore => ({
    id: 'x',
    success,
    toolAccuracy: 1,
    toolCalls: 0,
    steps: 1,
    tokens: 100,
    minutes: 0.5,
    source: 'model',
    reason: success ? 'done' : 'wrong',
    ...fields,
  });

  it('passes at the gate and averages tool accuracy over the tasks that called a tool', () => {
    const scores = [
      ...Array.from({ length: 8 }, () => score(true)),
      score(true, { toolCalls: 2, toolAccuracy: 0.5 }),
      score(false, { toolCalls: 1, toolAccuracy: 1 }),
    ];
    const s = summariseTaskEval(scores);
    expect(s).toMatchObject({
      total: 10,
      succeeded: 9,
      successRate: 0.9,
      toolAccuracy: 0.75,
      stepsPerTask: 1,
      tokensPerTask: 100,
      minutesPerTask: 0.5,
      gate: AGENT_TASK_GATE,
      passed: true,
    });
    expect(formatTaskEval(s, scores)).toMatch(
      /^tasks: 9 of 10 failures ended right \(90%\), gate 80% passed/,
    );
  });

  it('fails below the gate, and with no tasks at all', () => {
    expect(summariseTaskEval([score(true), score(false)]).passed).toBe(false);
    expect(summariseTaskEval([]).passed).toBe(false);
    expect(summariseTaskEval([score(true)]).toolAccuracy).toBe(1);
  });
});

describe('running a task through the agents', () => {
  it('a test problem: one tool call, the verdict, and no bug report', async () => {
    const log = new MemoryRunLog();
    const model = scriptedModel([{ call: 'test_history' }, { answer: verdict('test') }]);
    const t = task('strict-mode');
    const run = await runFailureToBugTask(t, { model: { label: 'scripted', model: model.model }, log });
    expect(run.label).toBe('test');
    expect(run.severity).toBeUndefined();
    expect(log.records).toHaveLength(1);
    const s = scoreTask(t, run);
    expect(s).toMatchObject({ success: true, toolCalls: 1, toolAccuracy: 1, steps: 2, tokens: 30 });
  });

  it('a product failure: the verdict, then a bug report at the severity the model gave', async () => {
    const t = task('orders-500');
    const productVerdict: TriageVerdict = {
      label: 'product',
      confidence: 'high',
      reason: 'The run data shows it.',
      evidence: ['from the run data'],
      nextStep: 'Write a bug report.',
      source: 'model',
    };
    const input = bugInputOf(t.input, productVerdict)!;
    const report = { ...bugByRules(input), severity: 'blocker' };
    const model = scriptedModel([{ answer: verdict('product') }, { answer: report }]);
    const run = await runFailureToBugTask(t, { model: { label: 'scripted', model: model.model } });
    expect(run).toMatchObject({ label: 'product', severity: 'blocker' });
    expect(run.records.map((r) => r.agent)).toEqual(['triage', 'bug']);
    expect(scoreTask(t, run)).toMatchObject({ success: true, toolCalls: 0, steps: 2 });
  });

  it('keeps every line it collects and still writes them to the real log', () => {
    const inner = new MemoryRunLog();
    const log = new CollectingLog(inner);
    log.write(record({}));
    expect(log.records).toHaveLength(1);
    expect(inner.records).toHaveLength(1);
  });
});
