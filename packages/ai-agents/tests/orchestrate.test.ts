// The orchestrated run (Phase 11, Sprint A3): one story from requirement to release note in a single
// run. The first test is the sprint's gate from docs/agentic-plan.md, run offline: the example story
// goes through all nine steps with a fake runner, every step is logged, and the release note is
// written. The rest check the parts: the rules' plan, the gates, a declined step, a run with nothing
// wired in, and the guards on what a run may write.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  type ExecutedTest,
  type ExecutionRunner,
  type FailureTriage,
  MemoryCheckpointStore,
  ORCHESTRATION_STEPS,
  orchestrate,
  orchestrationGates,
  orchestrationPlan,
  orchestrationRunId,
  parseStory,
  planFromConditions,
  planIsEmpty,
  runArtifactWriter,
  stepOutput,
  type StepLogLine,
  type StepResult,
  summarizeStep,
} from '../src';

const STORY = fs.readFileSync(
  path.resolve(__dirname, '..', '..', '..', 'docs', 'examples', 'sort-products.feature'),
  'utf8',
);
const SPEC = 'packages/playwright-framework/tests/journeys/checkout.spec.ts';
const GENERATED = 'packages/playwright-framework/tests/generated/sort-by-price-high-to-low.spec.ts';

const tempRuns = () => fs.mkdtempSync(path.join(os.tmpdir(), 'aiqa-orchestrate-'));
const fixedClock = () => new Date('2026-12-14T13:00:00.000Z');

const test = (title: string, status: ExecutedTest['status'], error?: string): ExecutedTest => ({
  title,
  file: SPEC,
  status,
  attempts: status === 'flaky' ? 2 : 1,
  passedOnRetry: status === 'flaky' ? 1 : 0,
  ...(error ? { error } : {}),
});

/** A runner that reports a fixed result for each spec, and records what it was asked to run. */
function fakeRunner(tests: ExecutedTest[]): { asked: string[][]; runner: ExecutionRunner } {
  const asked: string[][] = [];
  return {
    asked,
    runner: async (specs) => {
      asked.push(specs);
      return { runId: `run-${asked.length}`, tests: tests.filter((t) => specs.includes(t.file)) };
    },
  };
}

/** Triage by the error's wording, so the test decides each failure's label. */
const scriptedTriage: FailureTriage = async (failure) =>
  failure.error.includes('locator')
    ? { next: 'heal', label: 'test', reason: 'The locator no longer matches the page.', evidence: [] }
    : {
        next: 'bug',
        label: 'product',
        reason: 'The page showed the wrong order; the test did what it should.',
        evidence: ['Expected ascending prices'],
      };

const readLog = (folder: string): StepLogLine[] =>
  fs
    .readFileSync(path.join(folder, 'steps.jsonl'), 'utf8')
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l) as StepLogLine);

describe('the orchestrated run, story to release note (the A3 gate)', () => {
  it('runs all nine steps on the example story, logs each one and writes the release note', async () => {
    const runsDir = tempRuns();
    const { asked, runner } = fakeRunner([
      { ...test('products sort by price, low to high', 'failed', 'Error: Expected ascending prices') },
      { ...test('checkout needs a first name', 'failed', 'Error: locator getByRole(button) not found') },
      { ...test('checkout totals add up', 'passed') },
      { ...test('sort by price, high to low', 'passed'), file: GENERATED },
    ]);
    const approvals: string[] = [];
    const state = await orchestrate(
      { id: 'story-sort-gate', story: { story: STORY, title: 'Sort products by price', specs: [SPEC] } },
      {
        runsDir,
        store: new MemoryCheckpointStore(),
        now: fixedClock,
        approve: async ({ step }) => {
          approvals.push(step.id);
          return true;
        },
        deps: {
          runner,
          triageFailure: scriptedTriage,
          generate: async (plan) => ({
            specs: [
              { path: GENERATED, tests: [{ title: plan.plan.scenarios[1]!.title, conditionIds: ['AC2'] }] },
            ],
            rejected: [],
          }),
          proposeHeals: async (failures) =>
            failures.map((f) => ({
              locatorKey: `checkout.${f.test.title}`,
              status: 'proposed' as const,
              title: 'Use the button role for the continue button',
              source: 'rules' as const,
            })),
        },
      },
    );

    expect(state.status).toBe('done');
    expect(state.results.map((r) => r.stepId)).toEqual([...ORCHESTRATION_STEPS]);
    expect(state.results.every((r) => r.status === 'ok')).toBe(true);
    // A person was asked before the two steps that reach outside the run, and only those.
    expect(approvals).toEqual(['generate', 'execute']);
    // The story's new spec runs first, on its own, as the riskiest.
    expect(asked).toEqual([[GENERATED], [SPEC]]);

    const folder = path.join(runsDir, 'story-sort-gate');
    const log = readLog(folder);
    expect(log.map((l) => l.step)).toEqual([...ORCHESTRATION_STEPS]);
    expect(log.every((l) => l.status === 'ok' && l.summary.length > 0)).toBe(true);

    for (const file of ['requirement.md', 'plan.md', 'report.md', 'release-note.md'])
      expect(fs.existsSync(path.join(folder, file)), file).toBe(true);
    expect(fs.readdirSync(path.join(folder, 'bugs'))).toHaveLength(1);

    const results = new Map(state.results.map((r) => [r.stepId, r] as [string, StepResult]));
    const release = stepOutput(results, 'release');
    expect(release.decision).toBe('no-go');
    expect(release.source).toBe('rules');
    expect(Object.fromEntries(release.gates.map((g) => [g.name, g.status]))).toEqual({
      'Story is clear': 'open',
      'Every condition has a test planned': 'pass',
      'Specs written for the story': 'pass',
      'Tests pass': 'fail',
      'No product bugs': 'fail',
      'Heals and undecided failures reviewed': 'open',
    });
    expect(fs.readFileSync(path.join(folder, 'release-note.md'), 'utf8')).toContain('No-go');
    expect(stepOutput(results, 'report').passRate).toBe(50);
  });
});

describe('the plan by rules', () => {
  it('makes one scenario per condition with an outcome, with its Given and When as steps', () => {
    const plan = planFromConditions(parseStory(STORY));
    expect(plan.plan.scenarios.map((s) => s.title)).toEqual([
      'Sort by price, low to high',
      'Sort by price, high to low',
    ]);
    expect(plan.plan.scenarios[0]).toMatchObject({
      steps: ['I am logged in on the products page', 'I sort the products by price, low to high'],
      expected: ['the prices are shown from lowest to highest', 'all 6 products are still shown'],
    });
    expect(plan.coverage).toEqual([
      { conditionId: 'AC1', scenarios: [0] },
      { conditionId: 'AC2', scenarios: [1] },
    ]);
    expect(plan.uncovered).toEqual([]);
  });

  it('lists a condition with no outcome, or past the sixth, as uncovered with why', () => {
    const story = [
      'As a shopper I want a cart so that I can buy things.',
      '',
      'Acceptance criteria:',
      '- The cart should be easy to use.',
      ...Array.from(
        { length: 7 },
        (_, i) => `- Given ${i + 1} items in the cart when I open it then I see ${i + 1} rows`,
      ),
    ].join('\n');
    const plan = planFromConditions(parseStory(story));
    expect(plan.plan.scenarios).toHaveLength(6);
    expect(plan.uncovered.map((u) => u.why)).toEqual([
      'it names no outcome a test can check',
      'the plan holds 6 scenarios; plan it next',
    ]);
  });

  it('marks a story with nothing to test as empty, every condition uncovered', () => {
    const plan = planFromConditions(
      parseStory(
        'As a shopper I want speed so that I save time.\n\nAcceptance criteria:\n- It should be fast.',
      ),
    );
    expect(planIsEmpty(plan)).toBe(true);
    expect(plan.coverage).toEqual([]);
  });
});

describe('the run plan', () => {
  it('has the nine steps in order, with generate and execute needing a yes', () => {
    const plan = orchestrationPlan({ story: STORY, title: 'Sort products by price' });
    expect(plan.steps.map((s) => s.kind)).toEqual([...ORCHESTRATION_STEPS]);
    expect(plan.steps.filter((s) => s.risky).map((s) => s.id)).toEqual(['generate', 'execute']);
    expect(plan.goal).toBe('From the story "Sort products by price" to a release note');
  });

  it('does not ask before generate when no spec will be written', () => {
    const plan = orchestrationPlan({ story: STORY, writesSpecs: false });
    expect(plan.steps.filter((s) => s.risky).map((s) => s.id)).toEqual(['execute']);
  });

  it('asks before the bug step only when it files reports in a tracker', () => {
    const plan = orchestrationPlan({ story: STORY, filesBugs: true });
    expect(plan.steps.filter((s) => s.risky).map((s) => s.id)).toEqual(['generate', 'execute', 'bug']);
  });

  it('names a run after its story and the time', () => {
    expect(orchestrationRunId('Sort products by price!', fixedClock())).toBe(
      'story-sort-products-by-price-20261214130000',
    );
  });
});

describe('a run that cannot finish everything', () => {
  it('with nothing wired in, still writes a no-go release note that says why', async () => {
    const runsDir = tempRuns();
    const state = await orchestrate(
      { id: 'bare', story: { story: STORY, writesSpecs: false } },
      { runsDir, store: new MemoryCheckpointStore(), approve: async () => true, deps: {} },
    );
    expect(state.status).toBe('done');
    const results = new Map(state.results.map((r) => [r.stepId, r] as [string, StepResult]));
    expect(stepOutput(results, 'generate').reason).toBe('no spec generator was given');
    expect(stepOutput(results, 'execute')).toMatchObject({
      ran: false,
      reason: 'no spec tests this story yet',
    });
    expect(stepOutput(results, 'report').passRate).toBeUndefined();
    const gates = stepOutput(results, 'release').gates;
    expect(gates.find((g) => g.name === 'Tests pass')).toMatchObject({ status: 'open', owner: 'QA' });
    expect(stepOutput(results, 'release').decision).toBe('no-go');
  });

  it('stops at a declined step, logs where it stopped, and writes no release note', async () => {
    const runsDir = tempRuns();
    const state = await orchestrate(
      { id: 'declined', story: { story: STORY } },
      { runsDir, store: new MemoryCheckpointStore(), approve: async () => false, deps: {} },
    );
    expect(state.status).toBe('denied');
    const log = readLog(path.join(runsDir, 'declined'));
    expect(log.map((l) => `${l.step}:${l.status}`)).toEqual(['requirement:ok', 'plan:ok', 'generate:denied']);
    expect(log.at(-1)?.summary).toBe('A person declined this step.');
    expect(fs.existsSync(path.join(runsDir, 'declined', 'release-note.md'))).toBe(false);
  });

  it('shows a finished run as it is on --resume, running and logging nothing again', async () => {
    const runsDir = tempRuns();
    const store = new MemoryCheckpointStore();
    const first = await orchestrate(
      { id: 'again', story: { story: STORY, writesSpecs: false } },
      { runsDir, store, approve: async () => true, deps: {} },
    );
    const again = await orchestrate({ resume: 'again' }, { runsDir, store, deps: {} });
    expect(again).toEqual(first);
    expect(readLog(path.join(runsDir, 'again'))).toHaveLength(9);
  });
});

describe('filing bug reports from the run (Phase 12, I1)', () => {
  const failing = () =>
    fakeRunner([
      { ...test('products sort by price, low to high', 'failed', 'Error: Expected ascending prices') },
    ]);

  it('files each report after a yes, and keeps the issue with the report', async () => {
    const runsDir = tempRuns();
    const filed: { title: string; artifact?: string }[] = [];
    const approvals: string[] = [];
    const state = await orchestrate(
      { id: 'filed', story: { story: STORY, specs: [SPEC], writesSpecs: false, filesBugs: true } },
      {
        runsDir,
        store: new MemoryCheckpointStore(),
        approve: async ({ step }) => {
          approvals.push(step.id);
          return true;
        },
        deps: {
          runner: failing().runner,
          triageFailure: scriptedTriage,
          fileBug: async (report, artifact) => {
            filed.push({ title: report.title, ...(artifact ? { artifact } : {}) });
            return { key: 'SHOP-7', url: 'https://example.atlassian.net/browse/SHOP-7' };
          },
        },
      },
    );
    expect(state.status).toBe('done');
    expect(approvals).toEqual(['execute', 'bug']);
    expect(filed).toHaveLength(1);
    expect(filed[0]?.artifact).toMatch(/^bugs\/.+\.md$/);
    const results = new Map(state.results.map((r) => [r.stepId, r] as [string, StepResult]));
    expect(stepOutput(results, 'bug').reports[0]?.issue).toEqual({
      key: 'SHOP-7',
      url: 'https://example.atlassian.net/browse/SHOP-7',
    });
    expect(summarizeStep(results.get('bug')!)).toBe('1 bug report written, 1 filed.');
    const gate = stepOutput(results, 'release').gates.find((g) => g.name === 'No product bugs');
    expect(gate?.detail).toContain('(SHOP-7)');
  });

  it('keeps going when a report cannot be filed, and says why', async () => {
    const state = await orchestrate(
      { id: 'not-filed', story: { story: STORY, specs: [SPEC], writesSpecs: false, filesBugs: true } },
      {
        runsDir: tempRuns(),
        store: new MemoryCheckpointStore(),
        approve: async () => true,
        deps: {
          runner: failing().runner,
          triageFailure: scriptedTriage,
          fileBug: async () => {
            throw new Error('jira: 401 Unauthorized\nmore detail');
          },
        },
      },
    );
    expect(state.status).toBe('done');
    const results = new Map(state.results.map((r) => [r.stepId, r] as [string, StepResult]));
    expect(stepOutput(results, 'bug').reports[0]?.notFiled).toBe('jira: 401 Unauthorized');
    expect(summarizeStep(results.get('bug')!)).toBe('1 bug report written, 1 not filed.');
  });
});

describe('the gates', () => {
  it('all pass when the story is clear, planned, written, green and bug-free', () => {
    const conditions = parseStory(STORY);
    const gates = orchestrationGates({
      requirement: {
        conditions: { ...conditions, gaps: [], questions: [] },
        coveringSpecs: [],
        uncovered: [],
        searched: false,
        source: 'rules',
      },
      plan: { plan: planFromConditions(conditions), empty: false },
      generate: { specs: [], rejected: [] },
      execute: {
        ran: true,
        specs: [SPEC],
        runs: [{ risk: 'medium', runId: 'r1', specs: [SPEC] }],
        totals: { total: 2, passed: 1, failed: 0, flaky: 1, skipped: 0 },
        failures: [],
        tests: [],
        durationMs: 1000,
      },
      triage: { verdicts: [] },
      bug: { reports: [] },
      heal: { testFailures: 0, proposals: [] },
    });
    expect(gates.every((g) => g.status === 'pass')).toBe(true);
    expect(gates.find((g) => g.name === 'Tests pass')?.detail).toBe('2 of 2 tests passed');
  });
});

describe('guards', () => {
  it('writes only plain names inside the run folder', () => {
    const write = runArtifactWriter(tempRuns());
    expect(write('plan.md', '# Plan')).toBe('plan.md');
    expect(write('bugs/sort-order-wrong.md', '# Bug')).toBe('bugs/sort-order-wrong.md');
    for (const name of ['../escape.md', '/etc/passwd.md', 'bugs/../../x.md', 'notes.txt'])
      expect(() => write(name, 'x'), name).toThrow('is not a name a run may write');
  });

  it("refuses a step's damaged output by name, and summarises it plainly", () => {
    const damaged: StepResult = {
      stepId: 'plan',
      kind: 'plan',
      status: 'ok',
      output: { plan: 'not a plan' },
      startedAt: fixedClock().toISOString(),
      durationMs: 1,
    };
    expect(() => stepOutput(new Map([['plan', damaged]]), 'plan')).toThrow(
      "The plan step's saved output is damaged",
    );
    expect(() => stepOutput(new Map(), 'execute')).toThrow('The execute step has not run yet');
    expect(summarizeStep(damaged)).toBe('Done.');
  });
});
