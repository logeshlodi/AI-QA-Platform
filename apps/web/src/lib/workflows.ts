/**
 * Read-only views of orchestrated runs (Phase 11, Sprint A3): `pnpm aiqa orchestrate` keeps each run
 * in its own folder under .aiqa/runs/<id>, with the engine's checkpoint (state.json), one line per
 * finished step (steps.jsonl) and the evidence the steps wrote (requirement.md, plan.md, bugs/…).
 * Nothing here writes, and nothing is created when a folder is missing.
 */
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { workflowStateSchema, type WorkflowState } from '@aiqa/ai-agents';

/** Run ids as the engine writes them; anything else is refused before it reaches a path. */
const RUN_ID = /^[A-Za-z0-9_-]{1,80}$/;
/** The evidence files a run may hold: lower-case markdown names, at the top or under bugs/. */
const ARTIFACT = /^(?:bugs\/)?[a-z0-9][a-z0-9-]{0,80}\.md$/;
/** A page shows evidence, not whole logs: longer files are cut, and say so. */
const MAX_ARTIFACT_BYTES = 64 * 1024;

/** One line of steps.jsonl, as the orchestrate command appends it after each step. */
export const stepLogLineSchema = z.object({
  at: z.string(),
  runId: z.string(),
  step: z.string(),
  status: z.enum(['ok', 'failed', 'denied']),
  durationMs: z.number().int().min(0),
  summary: z.string(),
});
export type StepLogLine = z.infer<typeof stepLogLineSchema>;

/** Where a planned step stands: finished one way or another, or not reached yet. */
export type StepStanding = 'ok' | 'failed' | 'denied' | 'waiting' | 'not-reached';

export const STANDING_LABEL: Record<StepStanding, string> = {
  ok: 'Done',
  failed: 'Failed',
  denied: 'Declined',
  waiting: 'Next',
  'not-reached': 'Not reached',
};

/** Plain names for the orchestrated steps; a step of another kind shows its kind as it is. */
const STEP_TITLE: Record<string, string> = {
  requirement: 'Read the requirement',
  plan: 'Plan the tests',
  generate: 'Write the specs',
  execute: 'Run the tests',
  triage: 'Triage the failures',
  bug: 'Report the bugs',
  heal: 'Propose locator heals',
  report: 'Report the run',
  release: 'Decide on the release',
};
export const stepTitle = (kind: string): string => STEP_TITLE[kind] ?? kind;

export const RUN_STATUS_LABEL: Record<WorkflowState['status'], string> = {
  running: 'Running',
  done: 'Done',
  failed: 'Failed',
  denied: 'Stopped: a person declined a step',
};

export interface WorkflowRunSummary {
  id: string;
  goal: string;
  status: WorkflowState['status'];
  startedAt: string;
  updatedAt: string;
  stepsDone: number;
  stepsPlanned: number;
}

export interface WorkflowStepRow {
  id: string;
  kind: string;
  why?: string;
  risky: boolean;
  standing: StepStanding;
  /** The step log's one-line summary, or the engine's error for a failed step. */
  summary?: string;
  startedAt?: string;
  durationMs?: number;
}

export interface WorkflowArtifact {
  name: string;
  text: string;
  truncated: boolean;
}

export interface WorkflowRunView {
  state: WorkflowState;
  steps: WorkflowStepRow[];
  artifacts: WorkflowArtifact[];
}

/** Reads and checks one run's checkpoint; a missing, torn or hand-edited file is no run at all. */
function readState(dir: string, id: string): WorkflowState | undefined {
  if (!RUN_ID.test(id)) return undefined;
  const file = path.join(dir, id, 'state.json');
  if (!fs.existsSync(file)) return undefined;
  try {
    const parsed = workflowStateSchema.safeParse(JSON.parse(fs.readFileSync(file, 'utf8')));
    return parsed.success ? parsed.data : undefined;
  } catch {
    // A checkpoint cut short mid-write reads as no run rather than breaking the page.
    return undefined;
  }
}

/** The step log, oldest first. Lines that do not parse (a run killed mid-write) are skipped. */
export function readStepLog(dir: string, id: string): StepLogLine[] {
  if (!RUN_ID.test(id)) return [];
  const file = path.join(dir, id, 'steps.jsonl');
  if (!fs.existsSync(file)) return [];
  const lines: StepLogLine[] = [];
  for (const raw of fs.readFileSync(file, 'utf8').split('\n')) {
    if (!raw.trim()) continue;
    try {
      const parsed = stepLogLineSchema.safeParse(JSON.parse(raw));
      if (parsed.success) lines.push(parsed.data);
    } catch {
      // a torn line
    }
  }
  return lines;
}

/** Every run in the folder that has a readable checkpoint, newest first. */
export function listWorkflowRuns(dir: string): WorkflowRunSummary[] {
  if (!fs.existsSync(dir)) return [];
  const runs: WorkflowRunSummary[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const state = readState(dir, entry.name);
    if (!state) continue;
    runs.push({
      id: state.id,
      goal: state.goal,
      status: state.status,
      startedAt: state.startedAt,
      updatedAt: state.updatedAt,
      stepsDone: state.results.filter((r) => r.status === 'ok').length,
      stepsPlanned: state.plan.steps.length,
    });
  }
  return runs.sort((a, b) => b.startedAt.localeCompare(a.startedAt));
}

/**
 * Lines the plan up with what happened: each planned step gets the latest result for it, the log's
 * summary when there is one, and, when the run is still going, the first unfinished step reads "Next".
 */
export function stepRows(state: WorkflowState, log: StepLogLine[]): WorkflowStepRow[] {
  const latest = new Map(state.results.map((r) => [r.stepId, r]));
  const logged = new Map(log.map((l) => [l.step, l]));
  let nextMarked = false;
  return state.plan.steps.map((step) => {
    const result = latest.get(step.id);
    const base = { id: step.id, kind: step.kind, why: step.why, risky: step.risky };
    if (result) {
      return {
        ...base,
        standing: result.status,
        summary: logged.get(step.id)?.summary ?? result.error,
        startedAt: result.startedAt,
        durationMs: result.durationMs,
      };
    }
    // Only a running run has a next step; a stopped one leaves the rest unreached.
    const standing: StepStanding = state.status === 'running' && !nextMarked ? 'waiting' : 'not-reached';
    if (standing === 'waiting') nextMarked = true;
    return { ...base, standing };
  });
}

/** The run's evidence files, in a fixed order: the story's journey first, then any bug reports. */
export function readArtifacts(dir: string, id: string): WorkflowArtifact[] {
  if (!RUN_ID.test(id)) return [];
  const folder = path.join(dir, id);
  const names: string[] = [];
  for (const sub of ['', 'bugs/']) {
    const at = path.join(folder, sub);
    if (!fs.existsSync(at)) continue;
    for (const entry of fs.readdirSync(at, { withFileTypes: true })) {
      // Links are skipped so a run folder cannot point the page at a file outside it.
      if (entry.isFile() && ARTIFACT.test(sub + entry.name)) names.push(sub + entry.name);
    }
  }
  const ORDER = ['requirement.md', 'plan.md', 'report.md', 'release-note.md'];
  // The known files in the order the steps write them, then any other top-level file, then bugs.
  const rank = (n: string) =>
    ORDER.includes(n) ? ORDER.indexOf(n) : n.startsWith('bugs/') ? ORDER.length + 1 : ORDER.length;
  names.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
  return names.map((name) => {
    const buffer = fs.readFileSync(path.join(folder, name));
    const truncated = buffer.length > MAX_ARTIFACT_BYTES;
    return { name, text: buffer.subarray(0, MAX_ARTIFACT_BYTES).toString('utf8'), truncated };
  });
}

/** One run as the run page shows it, or undefined when there is no such run. */
export function loadWorkflowRun(dir: string, id: string): WorkflowRunView | undefined {
  const state = readState(dir, id);
  if (!state) return undefined;
  return { state, steps: stepRows(state, readStepLog(dir, id)), artifacts: readArtifacts(dir, id) };
}

/** What the live stream of a run compares: its status and where each step stands. */
export function workflowProgress(dir: string, id: string) {
  const state = readState(dir, id);
  if (!state) return undefined;
  const steps = stepRows(state, readStepLog(dir, id));
  return { status: state.status, steps: steps.map((s) => ({ id: s.id, standing: s.standing })) };
}
