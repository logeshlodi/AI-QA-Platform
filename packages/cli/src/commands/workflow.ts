// `aiqa agents workflow`: runs a plan of agent steps one at a time, with a checkpoint after each step
// in .aiqa/runs/<id>/, so `--resume <id>` carries on after a crash or a Ctrl+C (Phase 11, Sprint A1).
// The step kinds here only read: parse a story, triage a run, explain flaky tests. A step that would
// change something is marked risky in the plan and runs only when a person says yes on the terminal.
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import {
  type AgentCallOptions,
  buildTriageContexts,
  FileCheckpointStore,
  huntFlaky,
  MAX_STORY,
  parseStory,
  RUNS_DIR,
  type StepHandler,
  triage,
  type WorkflowPlan,
  workflowPlanSchema,
  type WorkflowState,
} from '@aiqa/ai-agents';
import type { StoredRun } from '@aiqa/reporting-engine';
import { insideDir } from './paths';

/** What the step handlers read: the run history, and the model and log every agent call uses. */
export interface WorkflowDeps extends AgentCallOptions {
  runs: () => StoredRun[];
}

// Each step's input comes from a plan file, which a person or a model wrote: checked like any outside data.
const storyInput = z.object({ story: z.string().min(1).max(MAX_STORY) });
const triageInput = z.object({
  suite: z.string().min(1).default('ui'),
  runId: z.string().optional(),
  limit: z.number().int().min(1).max(50).default(10),
});
const flakyInput = z.object({
  limit: z.number().int().min(1).max(10).default(5),
  window: z.number().int().min(3).max(100).default(20),
});

/** The step kinds a plan may use, by name. Outputs are plain JSON, because they go into the checkpoint. */
export function workflowHandlers(deps: WorkflowDeps): Record<string, StepHandler> {
  const call: AgentCallOptions = { model: deps.model, log: deps.log, timeoutMs: deps.timeoutMs };
  return {
    'parse-story': async ({ input }) => parseStory(storyInput.parse(input).story),

    triage: async ({ input }) => {
      const { suite, runId, limit } = triageInput.parse(input ?? {});
      const runs = deps.runs();
      const id = runId ?? latestRunId(runs, suite);
      if (!id) throw new Error(`there is no recorded "${suite}" run to triage`);
      const verdicts = [];
      for (const ctx of buildTriageContexts(runs, id).slice(0, limit)) {
        const v = await triage(ctx, call);
        verdicts.push({
          testId: ctx.testId,
          title: ctx.title,
          label: v.label,
          source: v.source,
          reason: v.reason,
        });
      }
      return { runId: id, verdicts };
    },

    // No rerun: a workflow step that starts browsers would need its own approval.
    'diagnose-flaky': async ({ input }) =>
      huntFlaky(deps.runs(), { ...call, ...flakyInput.parse(input ?? {}) }),
  };
}

function latestRunId(runs: StoredRun[], suite: string): string | undefined {
  return runs
    .filter((r) => r.run.suite === suite)
    .sort((a, b) => a.run.startedAt.localeCompare(b.run.startedAt))
    .at(-1)?.run.id;
}

/** The repository root: packages/cli/src/commands -> ../../../.. */
const REPO_ROOT = path.resolve(__dirname, '..', '..', '..', '..');

/**
 * Reads and checks a plan file, saying what is wrong in terms a person can fix. The path is taken
 * from the command line, so it must stay inside `base` (the repository): a plan named as
 * "../../elsewhere" is refused rather than read.
 */
export function readPlanFile(file: string, kinds: readonly string[], base = REPO_ROOT): WorkflowPlan {
  const target = insideDir(base, file);
  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(target, 'utf8'));
  } catch (error) {
    throw new Error(`Cannot read the plan ${file}: ${(error as Error).message}`);
  }
  const parsed = workflowPlanSchema.safeParse(raw);
  if (!parsed.success)
    throw new Error(
      `The plan ${file} is not valid:\n${parsed.error.issues
        .map((i) => `- ${i.path.join('.') || '(root)'}: ${i.message}`)
        .join('\n')}`,
    );
  // An unknown kind would only fail when the run reaches it; say so before anything runs.
  const unknown = parsed.data.steps.filter((s) => !kinds.includes(s.kind));
  if (unknown.length)
    throw new Error(
      `The plan ${file} uses step kinds this command does not have: ${unknown
        .map((s) => `${s.id} (${s.kind})`)
        .join(', ')}. Known kinds: ${kinds.join(', ')}.`,
    );
  return parsed.data;
}

/** One line per step, then how the run ended and how to carry on when it did not finish. */
export function formatWorkflowState(state: WorkflowState): string {
  const lines = [`Run ${state.id}: ${state.goal}`];
  for (const step of state.plan.steps) {
    const last = state.results.filter((r) => r.stepId === step.id).at(-1);
    const mark = !last ? 'not run' : last.status;
    const note = last?.error ? `  ${last.error.split('\n')[0]}` : '';
    lines.push(`  ${mark.padEnd(7)} ${step.id} (${step.kind})${note}`);
  }
  lines.push(`Status: ${state.status}${state.reason ? ` (${state.reason})` : ''}`);
  if (state.status === 'running') lines.push(`Carry on with: pnpm aiqa agents workflow --resume ${state.id}`);
  return lines.join('\n');
}

export interface SavedRun {
  id: string;
  status: string;
  done: number;
  steps: number;
  goal: string;
  updatedAt: string;
}

/** The saved runs, newest first. A damaged checkpoint is listed with its problem, not skipped. */
export function listSavedRuns(dir = RUNS_DIR): (SavedRun | { id: string; problem: string })[] {
  if (!fs.existsSync(dir)) return [];
  const store = new FileCheckpointStore(dir);
  const out: (SavedRun | { id: string; problem: string })[] = [];
  for (const id of fs.readdirSync(dir)) {
    if (!fs.existsSync(path.join(dir, id, 'state.json'))) continue;
    try {
      const s = store.load(id);
      if (!s) continue;
      const done = new Set(s.results.filter((r) => r.status === 'ok').map((r) => r.stepId)).size;
      out.push({
        id,
        status: s.status,
        done,
        steps: s.plan.steps.length,
        goal: s.goal,
        updatedAt: s.updatedAt,
      });
    } catch (error) {
      out.push({ id, problem: (error as Error).message.split('\n')[0] ?? 'damaged' });
    }
  }
  const when = (r: SavedRun | { problem: string }) => ('updatedAt' in r ? r.updatedAt : '');
  return out.sort((a, b) => when(b).localeCompare(when(a)));
}

export function formatSavedRuns(runs: ReturnType<typeof listSavedRuns>): string {
  if (!runs.length) return 'No saved workflow runs yet.';
  return runs
    .map((r) =>
      'problem' in r
        ? `${r.id}  damaged: ${r.problem}`
        : `${r.id}  ${r.status.padEnd(7)} ${r.done}/${r.steps} steps  ${r.updatedAt}  ${r.goal}`,
    )
    .join('\n');
}
