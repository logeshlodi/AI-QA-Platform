import { z } from 'zod';
import type { Outcome } from './http';

/**
 * One interface for the test-management tools (TestRail, Xray, Zephyr Scale): read a test case, and
 * publish a run's results against the cases its tests name. The test case comes back in the shape
 * the A4 readers already produce from these tools' exports, so it can go straight to the generator.
 * Like the trackers, a publish is a dry run unless the adapter was made with send on.
 */

export const RESULT_STATUSES = ['passed', 'failed', 'blocked', 'skipped'] as const;
export type ResultStatus = (typeof RESULT_STATUSES)[number];

export const caseResultSchema = z.object({
  /** The tool's id for the case: C123 (TestRail), PROJ-12 (Xray), PROJ-T12 (Zephyr Scale). */
  caseId: z.string().trim().min(1).max(80),
  status: z.enum(RESULT_STATUSES),
  /** The test's title and, when it failed, the first lines of its error. */
  comment: z.string().max(4000).default(''),
  durationMs: z.number().int().min(0).default(0),
});
export type CaseResult = z.infer<typeof caseResultSchema>;

export const runResultsSchema = z.object({
  /** What the run was: shown as the execution's summary where a tool has one. */
  name: z.string().trim().min(1).max(255),
  results: z.array(caseResultSchema).min(1),
});
export type RunResults = z.input<typeof runResultsSchema>;

export const managedStepSchema = z.object({
  action: z.string().min(1),
  data: z.string().optional(),
  expected: z.string().optional(),
});

export const managedTestCaseSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  preconditions: z.array(z.string()).default([]),
  steps: z.array(managedStepSchema).default([]),
  /** Where a person opens the case, when the tool's API says. */
  url: z.url().optional(),
});
export type ManagedTestCase = z.infer<typeof managedTestCaseSchema>;

export const publishedSchema = z.object({
  /** How many results were recorded. */
  count: z.number().int().min(0),
  /** The run, execution or cycle they went to, and where a person opens it. */
  target: z.string().min(1),
  url: z.url().optional(),
});
export type Published = z.infer<typeof publishedSchema>;

export interface TestManagementAdapter {
  readonly name: string;
  readTestCase(id: string): Promise<ManagedTestCase>;
  publishResults(run: RunResults): Promise<Outcome<Published>>;
}

/** Wraps an adapter so every input and answer is checked, whichever tool it is. */
export function checkedTestManagement(adapter: TestManagementAdapter): TestManagementAdapter {
  return {
    name: adapter.name,
    readTestCase: async (id) =>
      managedTestCaseSchema.parse(await adapter.readTestCase(caseResultSchema.shape.caseId.parse(id))),
    publishResults: async (run) => {
      const outcome = await adapter.publishResults(runResultsSchema.parse(run));
      return outcome.sent ? { ...outcome, data: publishedSchema.parse(outcome.data) } : outcome;
    },
  };
}

/** How each tool writes a case id in a test's title, tag or annotation. */
export const CASE_ID_PATTERNS = {
  testrail: /\bC\d+\b/,
  xray: /\b[A-Z][A-Z0-9_]*-\d+\b/,
  zephyr: /\b[A-Z][A-Z0-9_]*-T\d+\b/,
} as const;
export type TestManagementName = keyof typeof CASE_ID_PATTERNS;

// The parts of Playwright's JSON reporter output this reads; everything else is ignored.
const pwResult = z.object({
  status: z.string(),
  duration: z.number().default(0),
  error: z.object({ message: z.string().optional() }).loose().optional(),
});
const pwTest = z.object({
  annotations: z.array(z.object({ type: z.string(), description: z.string().optional() })).default([]),
  results: z.array(pwResult).default([]),
  status: z.string().optional(),
  projectName: z.string().optional(),
});
const pwSpec = z.object({
  title: z.string(),
  tags: z.array(z.string()).default([]),
  tests: z.array(pwTest).default([]),
});
type PwSuite = { title: string; specs?: z.input<typeof pwSpec>[]; suites?: PwSuite[] };
const pwSuite: z.ZodType<PwSuite> = z.lazy(() =>
  z.object({
    title: z.string(),
    specs: z.array(pwSpec).optional(),
    suites: z.array(pwSuite).optional(),
  }),
);
export const playwrightReportSchema = z.object({ suites: z.array(pwSuite) });

function statusOf(test: z.output<typeof pwTest>): ResultStatus {
  // The last attempt counts: a test that passed on retry passed.
  const last = test.results.at(-1)?.status;
  if (last === 'passed' || test.status === 'expected' || test.status === 'flaky') return 'passed';
  if (last === 'skipped' || test.status === 'skipped') return 'skipped';
  if (last === 'interrupted') return 'blocked';
  return 'failed';
}

function caseIdsOf(spec: z.output<typeof pwSpec>, test: z.output<typeof pwTest>, tool: TestManagementName) {
  const pattern = CASE_ID_PATTERNS[tool];
  const fromAnnotations = test.annotations
    .filter((a) => a.type.toLowerCase() === tool || a.type.toLowerCase() === 'case')
    .map((a) => a.description ?? '');
  const words = [...fromAnnotations, ...spec.tags.map((t) => t.replace(/^@/, '')), spec.title];
  const ids = new Set<string>();
  for (const word of words) {
    for (const match of word.matchAll(new RegExp(pattern.source, 'g'))) ids.add(match[0]);
  }
  return [...ids];
}

function specsOf(suite: PwSuite): z.output<typeof pwSpec>[] {
  return [...(suite.specs ?? []).map((spec) => pwSpec.parse(spec)), ...(suite.suites ?? []).flatMap(specsOf)];
}

/**
 * The results for one tool from Playwright's JSON report: every test that names a case (in an
 * annotation `{ type: 'testrail' }` or `{ type: 'case' }`, a tag, or its title) gives a result for
 * each case it names. A case named by several tests (one per browser) gets the worst of them.
 */
export function resultsFromPlaywright(report: unknown, tool: TestManagementName): CaseResult[] {
  const parsed = playwrightReportSchema.parse(report);
  const byCase = new Map<string, CaseResult>();
  const rank: Record<ResultStatus, number> = { skipped: 0, passed: 1, blocked: 2, failed: 3 };
  for (const spec of parsed.suites.flatMap(specsOf)) {
    for (const test of spec.tests) {
      const status = statusOf(test);
      const error = test.results.at(-1)?.error?.message?.split('\n').slice(0, 5).join('\n');
      const where = test.projectName ? ` (${test.projectName})` : '';
      const comment = [`${spec.title}${where}: ${status}`, error ?? ''].filter(Boolean).join('\n');
      const durationMs = Math.round(test.results.reduce((sum, r) => sum + r.duration, 0));
      for (const caseId of caseIdsOf(spec, test, tool)) {
        const before = byCase.get(caseId);
        if (!before) {
          byCase.set(caseId, { caseId, status, comment: comment.slice(0, 4000), durationMs });
          continue;
        }
        before.durationMs += durationMs;
        before.comment = `${before.comment}\n${comment}`.slice(0, 4000);
        if (rank[status] > rank[before.status]) before.status = status;
      }
    }
  }
  return [...byCase.values()];
}
