// Hand-off contracts (Phase 11, Sprint A0): the zod schema for what each agent passes to the next one
// in a run from a story to a release note. contracts.ts checks what a model may answer; these check
// what one step may hand the next, so a step that drifts is refused at the boundary rather than
// three agents later. tests/handoffs.test.ts holds a valid and invalid hand-off for each.
//
//   story ──► conditions ──► plan ──► spec ──► run result ──► triage ──► bug | heal | rerun | fix the
//   environment;  every gate's result ──► release note
import { z } from 'zod';
import { planSchema } from './planner/agent';
import { TRIAGE_LABELS } from './triage/context';

const line = (max = 300) => z.string().trim().min(1).max(max);
/** An acceptance condition's id within its story: AC1, AC2 and so on. */
const conditionId = z.string().regex(/^AC\d{1,3}$/, 'condition ids look like AC1');

/** A number in a condition, read by rules: "at most 5 items", "between 1 and 99", "within 2 s". */
export const limitSchema = z
  .object({
    op: z.enum(['max', 'min', 'range', 'exact', 'within']),
    value: z.number(),
    /** The upper end, for a range. */
    to: z.number().optional(),
    unit: z.string().max(30).optional(),
    /** The words the limit was read from. */
    text: line(120),
    /** Values worth a test: just below, at and just above each end. */
    boundaries: z.array(z.number()).max(6),
  })
  .refine((l) => (l.op === 'range') === (l.to !== undefined), {
    message: 'a range has an upper end ("to"), and only a range does',
  });
export type Limit = z.infer<typeof limitSchema>;

export const GAP_KINDS = [
  'no-criteria',
  'no-outcome',
  'vague',
  'over-limit',
  'no-negative-path',
  'open-item',
  'ambiguous',
  'no-value',
] as const;
export type GapKind = (typeof GAP_KINDS)[number];

export const conditionSchema = z.object({
  id: conditionId,
  text: line(600),
  /** given-when-then: a Gherkin scenario or a sentence with those words; rule: a "should" or
   * "must" sentence; note: any other line under the criteria. */
  kind: z.enum(['given-when-then', 'rule', 'note']),
  given: z.array(line()).max(12),
  when: z.array(line()).max(12),
  /** The Then steps. Named outcome, because an object with a then key looks like a promise. */
  outcome: z.array(line()).max(12),
  limits: z.array(limitSchema).max(6),
  /** Rows under a Scenario Outline's Examples. */
  examples: z.number().int().min(0).max(200).optional(),
});
export type Condition = z.infer<typeof conditionSchema>;

export const gapSchema = z.object({
  kind: z.enum(GAP_KINDS),
  /** The condition it is about; absent for a gap in the story as a whole. */
  conditionId: conditionId.optional(),
  detail: line(300),
  question: line(300),
});
export type Gap = z.infer<typeof gapSchema>;

/** Story → conditions: what the story parser (and, from Sprint A2, the requirement agent) hands on. */
export const storyConditionsSchema = z
  .object({
    story: z.object({
      title: line(160),
      format: z.enum(['gherkin', 'markdown', 'text']),
      asA: line(200).optional(),
      iWant: line(300).optional(),
      soThat: line(300).optional(),
    }),
    conditions: z.array(conditionSchema).max(50),
    gaps: z.array(gapSchema).max(50),
    questions: z.array(line(300)).max(50),
  })
  .refine((h) => new Set(h.conditions.map((c) => c.id)).size === h.conditions.length, {
    message: 'condition ids are unique',
  })
  .refine((h) => h.gaps.every((g) => !g.conditionId || h.conditions.some((c) => c.id === g.conditionId)), {
    message: 'a gap names a condition of this story',
  });
export type StoryConditions = z.infer<typeof storyConditionsSchema>;

/** Conditions → plan: the planner's plan, and which scenarios cover which condition. */
export const conditionsPlanSchema = z
  .object({
    story: line(160),
    plan: planSchema,
    coverage: z.array(z.object({ conditionId, scenarios: z.array(z.number().int().min(0)).min(1).max(6) })),
    /** Conditions no scenario covers, each with why (a question still open, out of scope). */
    uncovered: z.array(z.object({ conditionId, why: line() })),
  })
  .refine((h) => h.coverage.every((c) => c.scenarios.every((i) => i < h.plan.scenarios.length)), {
    message: 'coverage points at scenarios that are in the plan',
  })
  .refine((h) => !h.uncovered.some((u) => h.coverage.some((c) => c.conditionId === u.conditionId)), {
    message: 'a condition is either covered or uncovered, not both',
  });
export type ConditionsPlan = z.infer<typeof conditionsPlanSchema>;

/** Plan → spec: one generated spec file, waiting for review and approval before it is written. */
export const planSpecSchema = z.object({
  path: z
    .string()
    .regex(/^(?!\/)(?!.*\.\.)[\w./-]+\.spec\.ts$/, 'a relative path inside the repository, ending .spec.ts'),
  code: z.string().min(40).max(12_000),
  /** Each test in the file, and the conditions it checks. */
  tests: z.array(z.object({ title: line(120), conditionIds: z.array(conditionId).max(20) })).min(1),
  approved: z.boolean(),
});
export type PlanSpec = z.infer<typeof planSpecSchema>;

/** Run → triage: one failed test, with what Triage needs to decide why. */
export const runTriageSchema = z.object({
  runId: line(80),
  test: z.object({ title: line(300), file: line(300), project: line(80).optional() }),
  error: line(4_000),
  /** How many times it ran, first try included, and how many of those passed. */
  attempts: z.number().int().min(1).max(10),
  passedOnRetry: z.number().int().min(0).max(9),
  /** Paths to the run's evidence, relative to the report folder. */
  evidence: z
    .object({ trace: line().optional(), screenshot: line().optional(), log: line().optional() })
    .default({}),
});
export type RunTriage = z.infer<typeof runTriageSchema>;

const decided = { reason: line(400), evidence: z.array(line(200)).max(5) };

/** Triage → the next step. The label picks it, so a product failure cannot be "healed" away. */
export const triageNextSchema = z.discriminatedUnion('next', [
  z.object({ next: z.literal('bug'), label: z.literal('product'), ...decided }),
  z.object({
    next: z.literal('heal'),
    label: z.literal('test'),
    ...decided,
    /** The locator that stopped matching, when that is the reason. */
    locator: line().optional(),
  }),
  z.object({ next: z.literal('rerun'), label: z.literal('flaky'), ...decided }),
  z.object({ next: z.literal('fix-environment'), label: z.literal('environment'), ...decided }),
]);
export type TriageNext = z.infer<typeof triageNextSchema>;

/** The step each triage label leads to; triageNextSchema refuses any other pairing. */
export const NEXT_FOR_LABEL = {
  product: 'bug',
  test: 'heal',
  flaky: 'rerun',
  environment: 'fix-environment',
} as const satisfies Record<(typeof TRIAGE_LABELS)[number], TriageNext['next']>;

/** Every gate's result → the release agent. */
export const gatesReleaseSchema = z
  .object({
    release: line(80),
    gates: z
      .array(
        z.object({
          name: line(120),
          status: z.enum(['pass', 'fail', 'open']),
          detail: line(300).optional(),
          /** Who closes an open gate: a person or a team. */
          owner: line(80).optional(),
        }),
      )
      .min(1),
  })
  .refine((h) => h.gates.every((g) => g.status === 'pass' || g.detail), {
    message: 'a gate that failed or is open says why',
  });
export type GatesRelease = z.infer<typeof gatesReleaseSchema>;

/** Hand-off name → its schema. tests/handoffs.test.ts fails when one is added without cases. */
export const HANDOFF_CONTRACTS = {
  'story-conditions': storyConditionsSchema,
  'conditions-plan': conditionsPlanSchema,
  'plan-spec': planSpecSchema,
  'run-triage': runTriageSchema,
  'triage-next': triageNextSchema,
  'gates-release': gatesReleaseSchema,
} satisfies Record<string, z.ZodType>;
export type Handoff = keyof typeof HANDOFF_CONTRACTS;

/** Checks a hand-off and returns it typed, or throws with every problem listed, one per line. */
export function checkHandoff<H extends Handoff>(
  name: H,
  value: unknown,
): z.infer<(typeof HANDOFF_CONTRACTS)[H]> {
  const result = HANDOFF_CONTRACTS[name].safeParse(value);
  if (result.success) return result.data as z.infer<(typeof HANDOFF_CONTRACTS)[H]>;
  const problems = result.error.issues.map((i) => `- ${i.path.join('.') || '(top)'}: ${i.message}`);
  throw new Error(`The ${name} hand-off was refused:\n${problems.join('\n')}`);
}
