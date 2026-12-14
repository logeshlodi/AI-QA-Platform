// The execution agent (Phase 11, Sprint A2): risk per selected spec, the run riskiest first, and every
// failure handed to Triage. These tests run offline: a scripted model and a fake runner.
import { describe, expect, it } from 'vitest';
import {
  AGENT_EVALS,
  defaultTriage,
  executePlan,
  EXECUTION_CASES,
  HANDOFF_CONTRACTS,
  MemoryRunLog,
  planExecution,
  ratingProblems,
  renderExecution,
  renderExecutionPlan,
  riskByRules,
  triageContextOf,
  type ExecutedTest,
  type ExecutionRunner,
} from '../src';
import { scriptedModel } from './mock';

const model = (turns: Parameters<typeof scriptedModel>[0]) => ({
  label: 'scripted',
  model: scriptedModel(turns).model,
});

const CART = EXECUTION_CASES.find((c) => c.id === 'cart-page-change')!;
const BOOKING = EXECUTION_CASES.find((c) => c.id === 'booking-client-history')!;
const [cartSpec, checkoutSpec, loginSpec] = CART.selection.selected.map((s) => s.spec) as [
  string,
  string,
  string,
];

describe('riskByRules', () => {
  it('matches the labels of every eval case', () => {
    for (const c of EXECUTION_CASES)
      for (const s of c.selection.selected)
        expect(riskByRules(s).risk, `${c.id} ${s.spec}`).toBe(c.expected[s.spec]);
  });

  it('says why in words a reviewer can check', () => {
    const auth = BOOKING.selection.selected[2]!;
    expect(riskByRules(auth).why).toBe(
      'the impact map says it covers packages/api-framework/src/clients/booking.client.ts: the token is sent by every booking call, and it failed in its last run',
    );
  });
});

describe('planExecution', () => {
  it('keeps the model ratings when they rate every spec once, and orders the plan riskiest first', async () => {
    const log = new MemoryRunLog();
    const answer = {
      ratings: [
        { spec: loginSpec, risk: 'low', why: 'It loads the cart page only through the fixtures.' },
        { spec: cartSpec, risk: 'high', why: 'It imports the changed cart page.' },
        { spec: checkoutSpec, risk: 'high', why: 'Checkout reads the cart total from the cart page.' },
      ],
    };
    const plan = await planExecution(CART.selection, { model: model([{ answer }]), log });
    expect(plan.source).toBe('model');
    expect(plan.targets.map((t) => [t.spec.split('/').at(-1), t.risk])).toEqual([
      ['cart.spec.ts', 'high'],
      ['checkout.spec.ts', 'high'],
      ['login.spec.ts', 'low'],
    ]);
    expect(log.records[0]).toMatchObject({ agent: 'execution', source: 'model', prompt: 'execution@1' });
  });

  it('keeps the rules when the model misses a spec, invents one, or lowers one that failed last run', async () => {
    const [crud, search, auth] = BOOKING.selection.selected.map((s) => s.spec) as [string, string, string];
    const answer = {
      ratings: [
        { spec: crud, risk: 'high', why: 'It imports the changed booking client.' },
        { spec: auth, risk: 'low', why: 'Auth is only covered through the impact map.' },
        { spec: 'tests/made-up.spec.ts', risk: 'high', why: 'This spec does not exist at all.' },
      ],
    } as const;
    expect(ratingProblems(BOOKING.selection.selected, { ratings: [...answer.ratings] })).toEqual([
      `${auth} fails lately but was rated low`,
      'tests/made-up.spec.ts was not selected',
      `${search} not rated`,
    ]);
    const plan = await planExecution(BOOKING.selection, { model: model([{ answer }]) });
    expect(plan.source).toBe('rules');
    expect(plan.reason).toMatch(/^model ratings rejected \(/);
    expect(plan.targets.map((t) => t.risk)).toEqual(['high', 'high', 'medium']);
  });

  it('works with no model and asks none when the change reaches every spec', async () => {
    expect(await planExecution(CART.selection)).toMatchObject({
      source: 'rules',
      reason: 'no model configured',
    });
    const everything = { ...CART.selection, everything: true };
    const plan = await planExecution(everything, { model: model([{ fail: 'must not be called' }]) });
    expect(plan.reason).toBe('nothing to rate');
    expect(renderExecutionPlan(plan)).toContain('run the full suites');
  });

  it('renders the plan by risk, high first', async () => {
    const markdown = renderExecutionPlan(await planExecution(CART.selection));
    expect(markdown.indexOf('## High risk, run first')).toBeLessThan(
      markdown.indexOf('## Medium risk, run next'),
    );
    expect(markdown).toContain(
      `- \`${loginSpec}\`: it loads apps/web/src/pages/cart.page.ts through a shared file`,
    );
  });
});

const test = (
  over: Partial<ExecutedTest> & Pick<ExecutedTest, 'title' | 'file' | 'status'>,
): ExecutedTest => ({
  attempts: 1,
  passedOnRetry: 0,
  ...over,
});

describe('executePlan', () => {
  it('runs one risk level at a time, highest first, and hands each failure to Triage', async () => {
    const calls: string[][] = [];
    const runner: ExecutionRunner = async (specs) => {
      calls.push(specs);
      const n = calls.length;
      if (n === 1)
        return {
          runId: 'r1',
          tests: [
            test({ title: 'cart › shows the badge', file: cartSpec, status: 'passed' }),
            test({
              title: 'cart › removes an item',
              file: cartSpec,
              status: 'failed',
              attempts: 2,
              error: "Error: expect(locator).toHaveText(expected)\nExpected: '1'\nReceived: '2'",
              evidence: { trace: 'trace.zip' },
            }),
          ],
        };
      return { runId: `r${n}`, tests: [test({ title: `spec ${n}`, file: specs[0]!, status: 'passed' })] };
    };
    const plan = await planExecution(CART.selection);
    const result = await executePlan(plan, {
      runner,
      triageFailure: async (failure) => ({
        next: 'bug',
        label: 'product',
        reason: `the cart kept the item (${failure.test.title})`,
        evidence: [],
      }),
    });
    expect(calls).toEqual([[cartSpec], [checkoutSpec], [loginSpec]]);
    expect(result.totals).toEqual({ total: 4, passed: 3, failed: 1, flaky: 0, skipped: 0 });
    expect(result.failures).toHaveLength(1);
    expect(HANDOFF_CONTRACTS['run-triage'].safeParse(result.failures[0]!.handoff).success).toBe(true);
    expect(result.failures[0]!.handoff).toMatchObject({
      runId: 'r1',
      attempts: 2,
      evidence: { trace: 'trace.zip' },
    });
    expect(renderExecution(result)).toContain('- cart › removes an item (`');
    expect(renderExecution(result)).toContain('product → bug. the cart kept the item');
  });

  it('stops after the first level with a failure when asked, and says what it did not run', async () => {
    const runner: ExecutionRunner = async (specs) => ({
      runId: 'r',
      tests: [
        test({
          title: 'x',
          file: specs[0]!,
          status: 'failed',
          error: 'net::ERR_CONNECTION_REFUSED at http://localhost:3000',
        }),
      ],
    });
    const result = await executePlan(await planExecution(CART.selection), {
      runner,
      stopOnFailure: true,
      triageFailure: async () => undefined,
    });
    expect(result.runs.map((r) => r.risk)).toEqual(['high']);
    expect(result.notRun).toEqual(['medium', 'low']);
    expect(renderExecution(result)).toContain('Triage could not decide');
  });

  it('by default asks Triage, whose rules send a refused connection to fix-environment', async () => {
    const run = [
      test({
        title: 'a',
        file: cartSpec,
        status: 'failed',
        error: 'Error: page.goto: net::ERR_CONNECTION_REFUSED at http://localhost:3000/',
      }),
    ];
    const handoff = {
      runId: 'r1',
      test: { title: 'a', file: cartSpec },
      error: run[0]!.error!,
      attempts: 1,
      passedOnRetry: 0,
      evidence: {},
    };
    expect(triageContextOf(handoff, run)).toMatchObject({
      attempts: ['failed'],
      run: { failing: 1, total: 1 },
    });
    const next = await defaultTriage()(handoff, run);
    expect(next === undefined || HANDOFF_CONTRACTS['triage-next'].safeParse(next).success).toBe(true);
    expect(next?.next).toBe('fix-environment');
  });
});

describe('execution eval', () => {
  const evaluation = AGENT_EVALS.find((e) => e.agent === 'execution')!;

  it('passes its gate offline with ratings that match the labels', async () => {
    const turns = EXECUTION_CASES.map((c) => ({
      answer: {
        ratings: c.selection.selected.map((s) => ({
          spec: s.spec,
          risk: c.expected[s.spec]!,
          why: `Rated by how ${s.spec.split('/').at(-1)} reaches the change.`,
        })),
      },
    }));
    const report = await evaluation.run({ model: model(turns) });
    expect(report.total).toBe(11);
    expect(report.accuracy).toBeGreaterThanOrEqual(evaluation.gate);
    expect(report.bySource.model?.total).toBe(11);
  });
});
