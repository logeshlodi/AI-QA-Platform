import { reportBug, renderBugReport, type BugInput } from '../bug/agent';
import { judge, judgeIsDiscriminating, type Criterion, type Judgement } from '../judge';
import type { RunLog } from '../log';
import type { ModelChoice } from '../model';
import { planPage } from '../planner/agent';
import { reportRun, type RunFacts } from '../reporter/agent';
import { BUG_CASES, PLANNER_SNAPSHOTS, REPORTER_CASES } from './cases';

/**
 * Quality evals: an agent's prose scored by a judge model against a rubric (see `judge.ts`). They
 * sit beside the labelled evals in `index.ts`, which check what can be checked exactly; these score
 * what a reviewer would. The record is a trend (mean score per agent in the run history), and the
 * gate is a floor, not a target.
 */

export interface QualityContext {
  /** The model under test. */
  model: ModelChoice;
  /** The model that scores; the same one when none is set (see `AGENT_JUDGE_MODEL`). */
  judge: ModelChoice;
  log?: RunLog;
  timeoutMs?: number;
}

export interface QualityCase {
  id: string;
  /** The task as the agent got it, for the judge. */
  task: string;
  /** Runs the agent; the text to judge, or undefined with why there is none. */
  produce(ctx: QualityContext): Promise<{ text?: string; reason?: string }>;
}

export interface QualityEval {
  agent: string;
  measures: string;
  rubric: Criterion[];
  /** The lowest mean score (1 to 5) a run may have. */
  gate: number;
  cases: QualityCase[];
  /** Hand-written answers to one case's task, a good one and a poor one, to check the judge. */
  calibration: { task: string; good: string; poor: string };
}

export interface QualityCaseResult {
  id: string;
  judgement: Judgement;
  /** Why the agent gave nothing to judge, when it did not. */
  reason?: string;
}

export interface QualityReport {
  agent: string;
  /** Mean of the cases' means, 1 to 5; undefined when no case was judged. */
  mean?: number;
  gate: number;
  passed: boolean;
  /** Whether the judge passed the good sample and failed the poor one; if not, the run proves nothing. */
  judgeTrusted: boolean;
  calibration: { good?: number; poor?: number };
  cases: QualityCaseResult[];
}

const reporterTask = (facts: RunFacts) =>
  `Summarise this automated test run for a team lead, in Markdown, at most 150 words: lead with whether it needs action, then what failed and why, then anything flaky or slower.\n<run-facts>\n${JSON.stringify(facts, null, 2)}\n</run-facts>`;

const plannerTask = (s: (typeof PLANNER_SNAPSHOTS)[number]) =>
  `Write a test plan for the page at ${s.url}, from its accessibility tree: scenarios with numbered steps and expected results.\n<accessibility-tree>\n${s.snapshot}\n</accessibility-tree>`;

const bugTask = (input: BugInput) =>
  `Write a bug report for developers from this failed test, which triage judged a product bug: title, severity, summary, steps to reproduce, expected and actual results, evidence.\n<failure>\n${JSON.stringify(
    {
      test: input.failure.test,
      error: input.failure.error,
      trace: input.trace,
      triage: input.verdict.reason,
    },
    null,
    2,
  )}\n</failure>`;

const PRODUCT_BUG = REPORTER_CASES.find((c) => c.id === 'one-product-bug')!.facts;
const CHECKOUT_500 = BUG_CASES.find((c) => c.id === 'checkout-500')!.input;
const LOGIN = PLANNER_SNAPSHOTS.find((s) => s.id === 'login')!;

export const QUALITY_EVALS: QualityEval[] = [
  {
    agent: 'run-reporter',
    measures: 'run summaries a team lead can act on: verdict first, failures explained, short',
    gate: 3.5,
    rubric: [
      {
        id: 'verdict-first',
        question: 'Does it open with one sentence saying whether the run needs action?',
      },
      {
        id: 'failures-explained',
        // Applies to every run: one with no failures is judged on saying so plainly, not marked down.
        question:
          'If tests failed, does it name each one and the likely kind of problem (product, test, environment)? If none failed, does it say so plainly?',
      },
      { id: 'actionable', question: 'Would a team lead know what to do next after reading it?' },
      { id: 'concise', question: 'Is it short and free of filler, with nothing a team lead would skip?' },
    ],
    cases: REPORTER_CASES.map((c) => ({
      id: c.id,
      task: reporterTask(c.facts),
      produce: async (ctx) => {
        const report = await reportRun(c.facts, { model: ctx.model, log: ctx.log, timeoutMs: ctx.timeoutMs });
        return report.source === 'model'
          ? { text: report.markdown }
          : { reason: report.reason ?? 'the model gave no summary' };
      },
    })),
    calibration: {
      task: reporterTask(PRODUCT_BUG),
      good: `**Needs action: one product bug.** 46 of 48 passed (97.9%, down 2.1 points).

- **Failed:** \`inventory › lists six products\` (Expected: 6 Received: 5). Labelled a product problem: a product is missing from the inventory page. Raise it with the team that owns the catalogue.
- **Flaky:** \`login › shows the lock-out error\` passed on retry; keep an eye on it.`,
      poor: `The test run has completed. Tests were executed across the suite and various results were obtained. Some tests may have encountered issues during execution, and the overall pass rate changed compared with previous runs. It is generally recommended to review the results in detail and to investigate any failures as appropriate. Testing is an important part of quality assurance, and continued monitoring of results over time will help to ensure stability.`,
    },
  },
  {
    agent: 'planner',
    measures: 'test plans that cover the page, with steps concrete enough to automate',
    gate: 3.5,
    rubric: [
      { id: 'covers-goals', question: "Do the scenarios cover the page's main user goals?" },
      {
        id: 'concrete-steps',
        question: 'Are the steps concrete enough to automate: named elements, values and expected results?',
      },
      { id: 'negative-cases', question: 'Does it test failure and edge cases, not only the happy path?' },
      { id: 'distinct', question: 'Is each scenario distinct, with no repetition?' },
    ],
    cases: PLANNER_SNAPSHOTS.map((s) => ({
      id: s.id,
      task: plannerTask(s),
      produce: async (ctx) => {
        const result = await planPage(
          { name: s.id, url: s.url, snapshot: s.snapshot },
          { model: ctx.model, log: ctx.log, timeoutMs: ctx.timeoutMs },
        );
        return result.markdown ? { text: result.markdown } : { reason: result.reason ?? 'no plan' };
      },
    })),
    calibration: {
      task: plannerTask(LOGIN),
      good: `# Login page

### 1. A standard user signs in
1. Type "standard_user" in "Username" and "secret_sauce" in "Password".
2. Click "Login".
Expected: the inventory page opens with its product list.

### 2. A locked-out user is refused
1. Type "locked_out_user" and "secret_sauce", click "Login".
Expected: an error says the user has been locked out; the page stays on the login form.

### 3. A wrong password is refused
1. Type "standard_user" and "wrong_password", click "Login".
Expected: an error says the username and password do not match; both fields stay filled.

### 4. Empty fields are refused
1. Click "Login" with both fields empty.
Expected: an error says the username is required.`,
      poor: `# Test plan

### 1. Test the page
1. Open the page.
2. Check that the page works.
Expected: the page works.

### 2. Test the login
1. Log in.
Expected: login works.

### 3. Test the page again
1. Open the page and check it.
Expected: the page works correctly.`,
    },
  },
  {
    agent: 'bug',
    measures: 'bug reports a developer can act on without asking: what broke, how to see it, and the proof',
    gate: 3.5,
    rubric: [
      {
        id: 'user-view',
        question: 'Does the title say what is broken for a user, rather than repeat the test name?',
      },
      {
        id: 'reproducible',
        question: 'Could a developer follow the steps to see the bug, with nothing the facts do not show?',
      },
      {
        id: 'grounded',
        question:
          'Are the expected and actual results, and the severity, backed by the error, the requests and the trace?',
      },
      { id: 'concise', question: 'Is it short, with no guessing at causes the facts do not show?' },
    ],
    cases: BUG_CASES.map((c) => ({
      id: c.id,
      task: bugTask(c.input),
      produce: async (ctx) => {
        const report = await reportBug(c.input, { model: ctx.model, log: ctx.log, timeoutMs: ctx.timeoutMs });
        return report.source === 'model'
          ? { text: renderBugReport(report) }
          : { reason: report.reason ?? 'the model wrote no report' };
      },
    })),
    calibration: {
      task: bugTask(CHECKOUT_500),
      good: `# Placing an order fails with a server error

**Severity:** blocker

## Summary

Pressing Finish at checkout sends POST /api/orders, which answers 500, so the confirmation page never shows.

## Steps to reproduce

1. Open the cart with an item in it.
2. Press Checkout.
3. Press Finish.

## Expected

The "Thank you for your order!" heading.

## Actual

POST http://localhost:3000/api/orders answered 500 and no confirmation appears.`,
      poor: `# completes an order failed

**Severity:** minor

## Summary

The test failed. It might be a database problem or maybe the network was slow, or the payment provider is down.

## Steps to reproduce

1. Run the tests.

## Expected

It works.

## Actual

It does not work.`,
    },
  },
];

const mean = (xs: number[]) =>
  xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 100) / 100 : undefined;

/** Runs one quality eval: the judge's calibration first, then every case. */
export async function runQualityEval(q: QualityEval, ctx: QualityContext): Promise<QualityReport> {
  const opts = { model: ctx.judge, log: ctx.log, timeoutMs: ctx.timeoutMs };
  const good = await judge(q.calibration.task, q.calibration.good, q.rubric, opts);
  const poor = await judge(q.calibration.task, q.calibration.poor, q.rubric, opts);
  const judgeTrusted =
    good.mean !== undefined && poor.mean !== undefined && judgeIsDiscriminating(good.mean, poor.mean, q.gate);
  const cases: QualityCaseResult[] = [];
  for (const c of q.cases) {
    const { text, reason } = await c.produce(ctx);
    if (!text) {
      cases.push({ id: c.id, judgement: { scores: [], source: 'none', reason }, reason });
      continue;
    }
    cases.push({ id: c.id, judgement: await judge(c.task, text, q.rubric, opts) });
  }
  // A case the agent could not answer scores 1: no output is the worst output.
  const m = mean(cases.map((c) => c.judgement.mean ?? 1));
  return {
    agent: q.agent,
    mean: m,
    gate: q.gate,
    passed: judgeTrusted && m !== undefined && m >= q.gate,
    judgeTrusted,
    calibration: { good: good.mean, poor: poor.mean },
    cases,
  };
}

/** One readable block per agent, for the console and the CI log. */
export function formatQuality(r: QualityReport): string {
  const lines = [
    `${r.agent}: mean ${r.mean ?? '-'} / 5, gate ${r.gate} ${r.passed ? 'passed' : 'NOT reached'}`,
    `  judge check: good sample ${r.calibration.good ?? '-'}, poor sample ${r.calibration.poor ?? '-'} -> ${r.judgeTrusted ? 'trusted' : 'NOT trusted (scores below prove nothing)'}`,
  ];
  for (const c of r.cases) {
    if (c.judgement.mean === undefined) {
      lines.push(`  ${c.id}: not judged (${c.judgement.reason ?? c.reason ?? 'unknown'})`);
      continue;
    }
    const low = c.judgement.scores.filter((s) => s.score <= 3);
    lines.push(
      `  ${c.id}: ${c.judgement.mean}${low.length ? `; low: ${low.map((s) => `${s.criterion} ${s.score} (${s.reason})`).join('; ')}` : ''}`,
    );
  }
  return lines.join('\n');
}
