// The shapes of a workflow run (Phase 11, Sprint A1): a plan of typed steps, each step's result, and
// the state written to a checkpoint after every step. The state is read back from disk on --resume,
// so it is a zod schema, not only a type: a checkpoint edited by hand or cut short is refused.
import { z } from 'zod';

const id = z
  .string()
  .regex(/^[a-z0-9][a-z0-9-]{0,63}$/, 'lower-case letters, digits and hyphens, at most 64');

/** One step of a plan: which handler runs it, with what input, and whether a person must agree first. */
export const stepPlanSchema = z.object({
  id,
  /** The handler's name, as registered with the workflow (`run-specs`, `triage`). */
  kind: z.string().min(1).max(64),
  input: z.unknown(),
  /** Why the planner wants this step; shown to the person when the step needs approval. */
  why: z.string().max(300).optional(),
  /** A step that changes something outside the run (a file, a branch, a message). */
  risky: z.boolean().default(false),
});
export type StepPlan = z.infer<typeof stepPlanSchema>;

export const workflowPlanSchema = z
  .object({
    goal: z.string().min(1).max(600),
    steps: z.array(stepPlanSchema).min(1).max(20),
  })
  .refine((p) => new Set(p.steps.map((s) => s.id)).size === p.steps.length, {
    message: 'step ids must be unique',
    path: ['steps'],
  });
export type WorkflowPlan = z.infer<typeof workflowPlanSchema>;

export const STEP_STATUSES = ['ok', 'failed', 'denied'] as const;

export const stepResultSchema = z.object({
  stepId: id,
  kind: z.string(),
  status: z.enum(STEP_STATUSES),
  output: z.unknown().optional(),
  error: z.string().max(2000).optional(),
  startedAt: z.string(),
  durationMs: z.number().int().min(0),
});
export type StepResult = z.infer<typeof stepResultSchema>;

export const RUN_STATUSES = ['running', 'done', 'failed', 'denied'] as const;
export type RunStatus = (typeof RUN_STATUSES)[number];

/** Everything needed to carry on: the plan as it stands, what has run, and the budget spent. */
export const workflowStateSchema = z.object({
  /** Written by this version of the engine; a newer layout is refused rather than misread. */
  version: z.literal(1),
  id: z.string().regex(/^[A-Za-z0-9_-]{1,80}$/),
  goal: z.string(),
  status: z.enum(RUN_STATUSES),
  plan: workflowPlanSchema,
  results: z.array(stepResultSchema),
  replans: z.number().int().min(0),
  startedAt: z.string(),
  updatedAt: z.string(),
  /** Why the run stopped, when it did not finish. */
  reason: z.string().optional(),
});
export type WorkflowState = z.infer<typeof workflowStateSchema>;
