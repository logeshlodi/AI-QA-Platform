// What each step of an orchestrated run hands on (Phase 11, Sprint A3). A step's output is saved in
// the run's checkpoint and read back by the steps after it, by `--resume`, and by the web app's run
// page. A checkpoint is a file on disk, so every output is read back through its schema here rather
// than trusted: a hand-edited or cut-short state is refused with the step's name, not misread.
import { z } from 'zod';
import { conditionsPlanSchema, runTriageSchema, storyConditionsSchema, triageNextSchema } from '../handoffs';
import type { StepResult } from '../workflow';
import type { OrchestrationStep } from './plan';

/** A file the step wrote in the run's folder, relative to it: `plan.md`, `bugs/<slug>.md`. */
const artifact = z.string().min(1).max(200).optional();

export const requirementStepSchema = z.object({
  conditions: storyConditionsSchema,
  /** Specs the search found covering a condition: run with the story's own specs. */
  coveringSpecs: z.array(z.string()),
  /** Conditions nothing in the repository covers. */
  uncovered: z.array(z.string()),
  searched: z.boolean(),
  source: z.enum(['model', 'rules']),
  reason: z.string().optional(),
  artifact,
});

export const planStepSchema = z.object({ plan: conditionsPlanSchema, empty: z.boolean(), artifact });

export const generateStepSchema = z.object({
  /** Specs written and checked; the code itself stays in the files, not in the checkpoint. */
  specs: z.array(
    z.object({
      path: z.string(),
      tests: z.array(z.object({ title: z.string(), conditionIds: z.array(z.string()) })),
    }),
  ),
  /** Scenarios whose spec did not pass its checks, with the checks' first errors. */
  rejected: z.array(z.object({ scenario: z.string(), errors: z.array(z.string()) })),
  /** Why nothing was generated, when nothing was. */
  reason: z.string().optional(),
});

/** One test as the run reported it, kept short: the triage step needs the run's other failures. */
export const executedTestSchema = z.object({
  title: z.string(),
  file: z.string(),
  project: z.string().optional(),
  status: z.enum(['passed', 'failed', 'flaky', 'skipped']),
  error: z.string().optional(),
  attempts: z.number().int().min(1),
  passedOnRetry: z.number().int().min(0),
});

export const executeStepSchema = z.object({
  ran: z.boolean(),
  reason: z.string().optional(),
  specs: z.array(z.string()),
  runs: z.array(z.object({ risk: z.string(), runId: z.string(), specs: z.array(z.string()) })),
  totals: z.object({
    total: z.number().int(),
    passed: z.number().int(),
    failed: z.number().int(),
    flaky: z.number().int(),
    skipped: z.number().int(),
  }),
  failures: z.array(runTriageSchema),
  tests: z.array(executedTestSchema),
  durationMs: z.number().int().min(0),
});

export const triageStepSchema = z.object({
  verdicts: z.array(z.object({ failure: runTriageSchema, next: triageNextSchema.optional() })),
});

export const bugStepSchema = z.object({
  reports: z.array(
    z.object({
      title: z.string(),
      severity: z.string(),
      test: z.string(),
      artifact,
      /** The tracker issue, when the report was filed. */
      issue: z.object({ key: z.string(), url: z.string() }).optional(),
      /** Why filing failed, when it was tried and did. */
      notFiled: z.string().optional(),
    }),
  ),
});

export const healStepSchema = z.object({
  /** Failures Triage put down to the test itself: the ones a locator fix could mend. */
  testFailures: z.number().int().min(0),
  proposals: z.array(
    z.object({
      locatorKey: z.string(),
      status: z.string(),
      title: z.string().optional(),
      reason: z.string().optional(),
    }),
  ),
  reason: z.string().optional(),
});

export const reportStepSchema = z.object({
  /** Absent when no test ran: a rate of nothing is not 100%. */
  passRate: z.number().optional(),
  source: z.enum(['model', 'rules']),
  reason: z.string().optional(),
  artifact,
});

export const releaseStepSchema = z.object({
  decision: z.enum(['go', 'no-go']),
  headline: z.string(),
  gates: z.array(
    z.object({
      name: z.string(),
      status: z.enum(['pass', 'fail', 'open']),
      detail: z.string().optional(),
      owner: z.string().optional(),
    }),
  ),
  source: z.enum(['model', 'rules']),
  reason: z.string().optional(),
  artifact,
});

export const STEP_OUTPUTS = {
  requirement: requirementStepSchema,
  plan: planStepSchema,
  generate: generateStepSchema,
  execute: executeStepSchema,
  triage: triageStepSchema,
  bug: bugStepSchema,
  heal: healStepSchema,
  report: reportStepSchema,
  release: releaseStepSchema,
} satisfies Record<OrchestrationStep, z.ZodType>;

export type StepOutput<S extends OrchestrationStep> = z.infer<(typeof STEP_OUTPUTS)[S]>;

/** A step's output read back through its schema. Throws when the step has not run or its output is damaged. */
export function stepOutput<S extends OrchestrationStep>(
  results: ReadonlyMap<string, StepResult>,
  step: S,
): StepOutput<S> {
  const result = results.get(step);
  if (!result) throw new Error(`The ${step} step has not run yet, so the steps after it cannot start.`);
  const parsed = STEP_OUTPUTS[step].safeParse(result.output);
  if (!parsed.success)
    throw new Error(
      `The ${step} step's saved output is damaged: ${parsed.error.issues
        .slice(0, 3)
        .map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`)
        .join('; ')}`,
    );
  return parsed.data as StepOutput<S>;
}

/**
 * One line on what a finished step found, for the terminal and the run page. Unknown or damaged
 * output gets a plain line rather than an error, because a summary must never stop a listing.
 */
export function summarizeStep(result: StepResult): string {
  if (result.status === 'denied') return 'A person declined this step.';
  if (result.status === 'failed') return `Failed: ${result.error ?? 'no reason given'}`;
  const kind = result.kind as OrchestrationStep;
  const schema = (STEP_OUTPUTS as Record<string, z.ZodType>)[kind];
  const parsed = schema?.safeParse(result.output);
  if (!parsed?.success) return 'Done.';
  const o = parsed.data as never;
  return SUMMARIES[kind](o);
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const SUMMARIES: { [S in OrchestrationStep]: (o: StepOutput<S>) => string } = {
  requirement: (o) =>
    `${plural(o.conditions.conditions.length, 'condition')}, ${plural(o.conditions.questions.length, 'open question')}` +
    (o.searched
      ? `, ${plural(o.uncovered.length, 'condition')} nothing covers yet.`
      : '; the repository was not searched.'),
  plan: (o) =>
    o.empty
      ? 'No condition names an outcome to test yet.'
      : `${plural(o.plan.plan.scenarios.length, 'scenario')}, ${plural(o.plan.uncovered.length, 'condition')} not covered.`,
  generate: (o) =>
    o.specs.length || o.rejected.length
      ? `${plural(o.specs.length, 'spec')} written, ${plural(o.rejected.length, 'scenario')} rejected.`
      : `No specs written: ${o.reason ?? 'nothing to write'}.`,
  execute: (o) =>
    o.ran
      ? `${o.totals.passed} of ${plural(o.totals.total, 'test')} passed, ${o.totals.failed} failed, ${o.totals.flaky} flaky.`
      : `Nothing ran: ${o.reason ?? 'no specs'}.`,
  triage: (o) =>
    o.verdicts.length
      ? o.verdicts.map((v) => `${v.failure.test.title}: ${v.next?.label ?? 'undecided'}`).join('; ')
      : 'No failures to triage.',
  bug: (o) => {
    if (!o.reports.length) return 'No product bugs.';
    const filed = o.reports.filter((r) => r.issue).length;
    const failed = o.reports.filter((r) => r.notFiled).length;
    const extra = [filed ? `${filed} filed` : '', failed ? `${failed} not filed` : ''].filter(Boolean);
    const tail = extra.length ? `, ${extra.join(', ')}` : '';
    return `${plural(o.reports.length, 'bug report')} written${tail}.`;
  },
  heal: (o) =>
    o.proposals.length
      ? `${plural(o.proposals.length, 'locator fix', 'locator fixes')} proposed for review.`
      : o.testFailures
        ? `${plural(o.testFailures, 'test failure')}, no locator fix found${o.reason ? ` (${o.reason})` : ''}.`
        : 'No failures caused by the tests.',
  report: (o) =>
    o.passRate === undefined ? 'No tests ran, so there is no pass rate.' : `Pass rate ${o.passRate}%.`,
  release: (o) => `${o.decision === 'go' ? 'Go' : 'No-go'}: ${o.headline}`,
};
