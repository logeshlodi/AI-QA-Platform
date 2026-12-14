// One story from requirement to release note in a single run (Phase 11, Sprint A3). This file puts
// the plan, the handlers and the workflow engine together: the run is checkpointed after every step
// (so `--resume` carries on), every step is logged to steps.jsonl beside the checkpoint, and each
// step's Markdown lands in the same folder, which is what the web app's run page reads.
import fs from 'node:fs';
import path from 'node:path';
import {
  type CheckpointStore,
  RUNS_DIR,
  resumeWorkflow,
  runWorkflow,
  type StepApprover,
  type StepResult,
  type WorkflowState,
} from '../workflow';
import { orchestrationHandlers, type OrchestrationDeps } from './handlers';
import { orchestrationPlan, type OrchestrationInput } from './plan';
import { summarizeStep } from './steps';

export * from './plan';
export * from './steps';
export * from './gates';
export * from './handlers';

/** Names the steps may write: `plan.md`, `bugs/<slug>.md`. Nothing with a path of its own. */
const ARTIFACT_NAME = /^(?:bugs\/)?[a-z0-9][a-z0-9-]{0,80}\.md$/;

/**
 * Writes a run's Markdown into its own folder and nowhere else: the name is checked against a fixed
 * pattern, so a story title or a model's answer cannot steer a write outside the run.
 */
export function runArtifactWriter(folder: string): (name: string, text: string) => string {
  return (name, text) => {
    if (!ARTIFACT_NAME.test(name)) throw new Error(`"${name}" is not a name a run may write.`);
    const file = path.join(folder, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
    return name;
  };
}

/** One line of steps.jsonl: what ran, how it ended, and what it found, in a sentence. */
export interface StepLogLine {
  at: string;
  runId: string;
  step: string;
  status: StepResult['status'];
  durationMs: number;
  summary: string;
}

/** Appends one line per finished step: the run's log, read by the run page and by people. */
export function appendStepLog(folder: string, result: StepResult, runId: string, at = new Date()): void {
  const line: StepLogLine = {
    at: at.toISOString(),
    runId,
    step: result.stepId,
    status: result.status,
    durationMs: result.durationMs,
    summary: summarizeStep(result),
  };
  fs.mkdirSync(folder, { recursive: true });
  fs.appendFileSync(path.join(folder, 'steps.jsonl'), `${JSON.stringify(line)}\n`);
}

export interface OrchestrateOptions {
  deps: OrchestrationDeps;
  store: CheckpointStore;
  approve?: StepApprover;
  /** The folder runs live in: one sub-folder per run. Default: the repository's .aiqa/runs. */
  runsDir?: string;
  /** Called after each step is saved and logged, so the CLI can print progress. */
  onStep?: (result: StepResult, state: WorkflowState) => void;
  now?: () => Date;
}

/** A run id from the story's title and the time: readable in a folder listing, unique per second. */
export function orchestrationRunId(title: string, at = new Date()): string {
  const words = title
    .toLowerCase()
    .split(/[^a-z0-9]/)
    .filter(Boolean)
    .join('-')
    .slice(0, 40);
  const stamp = at.toISOString().slice(0, 19).replace(/[-:T]/g, '');
  return `story-${(words.endsWith('-') ? words.slice(0, -1) : words) || 'run'}-${stamp}`;
}

/** Runs a story, or carries on a saved run when `resume` names one. */
export async function orchestrate(
  start: { story: OrchestrationInput; id: string } | { resume: string },
  options: OrchestrateOptions,
): Promise<WorkflowState> {
  const runsDir = options.runsDir ?? RUNS_DIR;
  const id = 'resume' in start ? start.resume : start.id;
  const folder = path.join(runsDir, id);
  const handlers = orchestrationHandlers({
    ...options.deps,
    writeArtifact: options.deps.writeArtifact ?? runArtifactWriter(folder),
    ...(options.now ? { now: options.now } : {}),
  });
  const common = {
    handlers,
    store: options.store,
    ...(options.approve ? { approve: options.approve } : {}),
    ...(options.now ? { now: options.now } : {}),
    // Nine steps and no re-planning: a failed step stops the run with its reason. A run cut off
    // part-way (the process killed) is still running in its checkpoint, and --resume carries it on.
    maxSteps: 20,
    onStep: (result: StepResult, state: WorkflowState) => {
      appendStepLog(folder, result, state.id, options.now?.());
      options.onStep?.(result, state);
    },
  };
  if ('resume' in start) {
    const saved = options.store.load(id);
    if (!saved) throw new Error(`There is no saved run called ${id}.`);
    // A run that already ended is shown as it is: nothing runs, and nothing is logged twice.
    if (saved.status !== 'running') return saved;
  }
  const state =
    'resume' in start
      ? await resumeWorkflow(id, common)
      : await runWorkflow(orchestrationPlan(start.story), { ...common, id });
  // The engine reports a step that failed or was declined by ending the run, not through onStep, so
  // the step that stopped the run is logged here: the log then always says where a run stopped.
  const last = state.results.at(-1);
  if (last && last.status !== 'ok' && state.status !== 'running') {
    appendStepLog(folder, last, state.id, options.now?.());
    options.onStep?.(last, state);
  }
  return state;
}
