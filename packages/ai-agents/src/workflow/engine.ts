// The planner-and-executor loop (Phase 11, Sprint A1): a plan of typed steps, run one at a time.
// After every step the run's state goes to a checkpoint, so a run killed half-way resumes from the
// last finished step. A failed step can be re-planned (a bounded number of times), and a risky step
// runs only when a person agrees to that step, with what the run has found so far as evidence.
// Every run is one trace: a root span for the run and a child span per step, by the Gen AI
// conventions, so a run can be followed step by step in Jaeger or Tempo or in spans.jsonl.
import { randomUUID } from 'node:crypto';
import type { Tracer } from '@opentelemetry/api';
import { inAgentSpan } from '../tracing';
import { type CheckpointStore, MemoryCheckpointStore } from './checkpoint';
import {
  type WorkflowPlan,
  workflowPlanSchema,
  type StepPlan,
  type StepResult,
  type WorkflowState,
} from './types';

export interface StepContext {
  goal: string;
  input: unknown;
  /** The latest successful result of every step that has run, by step id. */
  results: ReadonlyMap<string, StepResult>;
}

/** Runs one kind of step. What it returns is the step's output; what it throws fails the step. */
export type StepHandler = (context: StepContext) => Promise<unknown>;

/** What a person sees before a risky step: the step, why, and what the run has found so far. */
export interface StepApprovalRequest {
  runId: string;
  goal: string;
  step: StepPlan;
  evidence: { stepId: string; kind: string; output: string }[];
}

/** Answers whether a risky step may run. The CLI asks on the terminal; the chat app shows a button. */
export type StepApprover = (request: StepApprovalRequest) => Promise<boolean>;

/** The safe default: no person present, no risky steps. */
export const denyRiskySteps: StepApprover = async () => false;

/**
 * Asked when a step fails: returns the steps still to run, or undefined to give up. Steps the run
 * has already finished are kept and not run again, even if the new plan lists them.
 */
export type Replanner = (failure: {
  goal: string;
  plan: WorkflowPlan;
  results: StepResult[];
  failed: StepResult;
}) => Promise<WorkflowPlan | undefined>;

export interface WorkflowOptions {
  handlers: Readonly<Record<string, StepHandler>>;
  /** Where the state goes after each step. Default: in memory (no resume after a crash). */
  store?: CheckpointStore;
  approve?: StepApprover;
  replan?: Replanner;
  /** Re-plans allowed in one run. Default 2. */
  maxReplans?: number;
  /** Steps run in all, failed ones and re-planned ones included: the run's shared budget. Default 20. */
  maxSteps?: number;
  /** Called after each step's checkpoint is saved (tracing uses it; tests use it to stop a run). */
  onStep?: (result: StepResult, state: WorkflowState) => void | Promise<void>;
  now?: () => Date;
  /**
   * Where the run's spans go. Default: the global tracer, which records nothing until a process
   * calls startAgentTracing, so a run without tracing pays next to nothing for it.
   */
  tracer?: Tracer;
}

/** Starts a run from a plan. The plan is checked first: a plan from a model is outside data. */
export async function runWorkflow(
  plan: WorkflowPlan,
  options: WorkflowOptions & { id?: string },
): Promise<WorkflowState> {
  const checked = workflowPlanSchema.parse(plan);
  const now = (options.now ?? (() => new Date()))().toISOString();
  const state: WorkflowState = {
    version: 1,
    id: options.id ?? `wf-${randomUUID().slice(0, 8)}`,
    goal: checked.goal,
    status: 'running',
    plan: checked,
    results: [],
    replans: 0,
    startedAt: now,
    updatedAt: now,
  };
  const store = options.store ?? new MemoryCheckpointStore();
  store.save(state);
  return carryOn(state, { ...options, store });
}

/** Carries on a run from its checkpoint. A run that already finished is returned as it is. */
export async function resumeWorkflow(
  id: string,
  options: WorkflowOptions & { store: CheckpointStore },
): Promise<WorkflowState> {
  const state = options.store.load(id);
  if (!state) throw new Error(`There is no checkpoint for run ${id}.`);
  return state.status === 'running' ? carryOn(state, options) : state;
}

/** Runs what is left of a run inside the run's span; a resumed run is a new trace with the same id. */
async function carryOn(
  state: WorkflowState,
  options: WorkflowOptions & { store: CheckpointStore },
): Promise<WorkflowState> {
  return inAgentSpan(
    {
      operation: 'invoke_agent',
      agent: 'workflow',
      conversationId: state.id,
      extra: { 'workflow.resumed': state.results.length > 0 },
    },
    async (span) => {
      const finished = await runSteps(state, options);
      // A failed or declined run is an outcome, not a crash, so the span stays OK and says which.
      span.set('workflow.status', finished.status);
      span.set('workflow.steps', finished.results.length);
      if (finished.reason) span.set('workflow.reason', finished.reason.slice(0, 300));
      return finished;
    },
    options.tracer,
  );
}

async function runSteps(
  state: WorkflowState,
  options: WorkflowOptions & { store: CheckpointStore },
): Promise<WorkflowState> {
  const clock = options.now ?? (() => new Date());
  const maxSteps = options.maxSteps ?? 20;
  for (;;) {
    const step = nextStep(state);
    if (!step) return finish(state, 'done', undefined, options.store, clock);
    if (state.results.length >= maxSteps)
      return finish(state, 'failed', `the step budget (${maxSteps}) ran out`, options.store, clock);

    const result = await runStep(state, step, options, clock);
    state.results.push(result);
    if (result.status === 'denied')
      return finish(state, 'denied', `a person declined step ${step.id}`, options.store, clock);
    if (result.status === 'failed' && !(await replanAfter(state, result, options)))
      return finish(state, 'failed', `step ${step.id} failed: ${result.error}`, options.store, clock);

    state.updatedAt = clock().toISOString();
    options.store.save(state);
    await options.onStep?.(result, state);
  }
}

/** The first planned step without a successful result. */
function nextStep(state: WorkflowState): StepPlan | undefined {
  const done = doneIds(state);
  return state.plan.steps.find((s) => !done.has(s.id));
}

function doneIds(state: WorkflowState): Set<string> {
  return new Set(state.results.filter((r) => r.status === 'ok').map((r) => r.stepId));
}

async function runStep(
  state: WorkflowState,
  step: StepPlan,
  options: WorkflowOptions,
  clock: () => Date,
): Promise<StepResult> {
  const started = clock();
  const base = { stepId: step.id, kind: step.kind, startedAt: started.toISOString() };
  const elapsed = (): number => Math.max(0, clock().getTime() - started.getTime());
  const handler = options.handlers[step.kind];
  if (!handler)
    return { ...base, status: 'failed', error: `no handler for steps of kind "${step.kind}"`, durationMs: 0 };
  if (step.risky && !(await (options.approve ?? denyRiskySteps)(approvalRequest(state, step))))
    return { ...base, status: 'denied', durationMs: elapsed() };
  try {
    // The handler runs inside the step's span, so an agent's own spans (a model call, a tool) nest
    // under it, and a thrown error marks this step's span as failed before the run records it.
    const output = await inAgentSpan(
      {
        operation: 'invoke_agent',
        agent: step.kind,
        conversationId: state.id,
        extra: { 'step.id': step.id, 'step.risky': step.risky },
      },
      () => handler({ goal: state.goal, input: step.input, results: latestResults(state) }),
      options.tracer,
    );
    return { ...base, status: 'ok', output, durationMs: elapsed() };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { ...base, status: 'failed', error: message.slice(0, 2000), durationMs: elapsed() };
  }
}

function latestResults(state: WorkflowState): Map<string, StepResult> {
  const out = new Map<string, StepResult>();
  for (const r of state.results) if (r.status === 'ok') out.set(r.stepId, r);
  return out;
}

function approvalRequest(state: WorkflowState, step: StepPlan): StepApprovalRequest {
  const evidence = [...latestResults(state).values()].map((r) => ({
    stepId: r.stepId,
    kind: r.kind,
    // Enough to judge by, short enough to read on a phone.
    output: (JSON.stringify(r.output) ?? 'nothing').slice(0, 500),
  }));
  return { runId: state.id, goal: state.goal, step, evidence };
}

/** Swaps in a new plan for what is left. Returns false when there is no re-plan to be had. */
async function replanAfter(
  state: WorkflowState,
  failed: StepResult,
  options: WorkflowOptions,
): Promise<boolean> {
  if (!options.replan || state.replans >= (options.maxReplans ?? 2)) return false;
  const proposal = await options.replan({
    goal: state.goal,
    plan: state.plan,
    results: state.results,
    failed,
  });
  if (!proposal) return false;
  const next = workflowPlanSchema.parse(proposal);
  const done = doneIds(state);
  const kept = state.plan.steps.filter((s) => done.has(s.id));
  state.plan = { goal: state.goal, steps: [...kept, ...next.steps.filter((s) => !done.has(s.id))] };
  state.replans++;
  return true;
}

function finish(
  state: WorkflowState,
  status: WorkflowState['status'],
  reason: string | undefined,
  store: CheckpointStore,
  clock: () => Date,
): WorkflowState {
  state.status = status;
  if (reason) state.reason = reason;
  state.updatedAt = clock().toISOString();
  store.save(state);
  return state;
}
