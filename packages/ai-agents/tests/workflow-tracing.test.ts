// Workflow runs as traces (Phase 11, Sprint A1): one root span per run and one child span per step,
// read here from spans.jsonl, the same spans an OTLP backend such as Jaeger or Tempo would receive.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  type AgentTracing,
  MemoryCheckpointStore,
  resumeWorkflow,
  runWorkflow,
  type SpanLine,
  startAgentTracing,
  type StepHandler,
  type WorkflowPlan,
} from '../src';

const plan: WorkflowPlan = {
  goal: 'triage the last UI run',
  steps: [
    { id: 'story', kind: 'parse-story', input: {}, risky: false },
    { id: 'triage', kind: 'triage', input: {}, risky: false },
    { id: 'flaky', kind: 'diagnose-flaky', input: {}, risky: false },
  ],
};

const handlers: Record<string, StepHandler> = {
  'parse-story': async () => ({ criteria: 2 }),
  triage: async () => ({ verdicts: 1 }),
  'diagnose-flaky': async () => ({ flaky: 0 }),
};

let tracing: AgentTracing | undefined;
afterEach(async () => {
  await tracing?.shutdown();
  tracing = undefined;
});

function start(): { tracing: AgentTracing; lines: () => SpanLine[] } {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'aiqa-wf-spans-')), 'spans.jsonl');
  tracing = startAgentTracing({ file, endpoint: '', register: false });
  const lines = (): SpanLine[] =>
    fs
      .readFileSync(file, 'utf8')
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l) as SpanLine);
  return { tracing, lines };
}

describe('workflow tracing', () => {
  it('records a run as one trace: the run as root, each step as its child, in order', async () => {
    const { tracing: t, lines } = start();
    await runWorkflow(plan, { handlers, id: 'wf-trace', tracer: t.tracer });

    const spans = lines();
    const root = spans.find((s) => s.name === 'invoke_agent workflow')!;
    expect(root.parentSpanId).toBeUndefined();
    expect(root.attributes).toMatchObject({
      'gen_ai.conversation.id': 'wf-trace',
      'aiqa.workflow.status': 'done',
      'aiqa.workflow.steps': 3,
      'aiqa.workflow.resumed': false,
    });
    const steps = spans.filter((s) => s !== root);
    expect(steps.map((s) => s.attributes['aiqa.step.id'])).toEqual(['story', 'triage', 'flaky']);
    for (const step of steps) {
      expect(step.traceId).toBe(root.traceId);
      expect(step.parentSpanId).toBe(root.spanId);
      expect(step.attributes['gen_ai.conversation.id']).toBe('wf-trace');
    }
  });

  it('marks a failed step as an error but the run span as OK with the run status', async () => {
    const { tracing: t, lines } = start();
    const failing = {
      ...handlers,
      triage: async () => {
        throw new Error('there is no recorded "ui" run to triage');
      },
    };
    const state = await runWorkflow(plan, { handlers: failing, id: 'wf-fail', tracer: t.tracer });
    expect(state.status).toBe('failed');

    const spans = lines();
    expect(spans.find((s) => s.name === 'invoke_agent triage')).toMatchObject({
      status: 'error',
      error: 'there is no recorded "ui" run to triage',
    });
    expect(spans.find((s) => s.name === 'invoke_agent workflow')).toMatchObject({
      status: 'ok',
      attributes: expect.objectContaining({ 'aiqa.workflow.status': 'failed' }),
    });
  });

  it('records a resumed run as a new trace with the same run id and only the steps left', async () => {
    const { tracing: t, lines } = start();
    const store = new MemoryCheckpointStore();
    // Stop the run after the first step, as a killed process would.
    await expect(
      runWorkflow(plan, {
        handlers,
        store,
        id: 'wf-resume',
        tracer: t.tracer,
        onStep: () => {
          throw new Error('stopped');
        },
      }),
    ).rejects.toThrow('stopped');
    await resumeWorkflow('wf-resume', { handlers, store, tracer: t.tracer });

    const spans = lines();
    const roots = spans.filter((s) => s.name === 'invoke_agent workflow');
    expect(roots).toHaveLength(2);
    expect(roots[0]!.traceId).not.toBe(roots[1]!.traceId);
    expect(roots[1]!.attributes).toMatchObject({
      'gen_ai.conversation.id': 'wf-resume',
      'aiqa.workflow.resumed': true,
    });
    const resumedSteps = spans.filter((s) => s.traceId === roots[1]!.traceId && s !== roots[1]);
    expect(resumedSteps.map((s) => s.attributes['aiqa.step.id'])).toEqual(['triage', 'flaky']);
  });

  it('runs the same with no tracing started', async () => {
    const state = await runWorkflow(plan, { handlers });
    expect(state.status).toBe('done');
  });
});
