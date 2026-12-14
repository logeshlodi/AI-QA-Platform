import { judge, judgeIsDiscriminating, type Criterion, type Judgement } from '../judge';
import type { GatesRelease } from '../handoffs';
import type { RunLog } from '../log';
import type { ModelChoice } from '../model';
import { planPage } from '../planner/agent';
import { noteRelease, renderReleaseNote } from '../release/agent';
import { reportRun, type RunFacts } from '../reporter/agent';
import { PLANNER_SNAPSHOTS, RELEASE_CASES, REPORTER_CASES } from './cases';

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

const releaseTask = (h: GatesRelease) =>
  `Write the go or no-go note for this release from every gate's result: the decision first, why, and what is still open with who closes it.\n<gates>\n${JSON.stringify(h, null, 2)}\n</gates>`;

const PRODUCT_BUG = REPORTER_CASES.find((c) => c.id === 'one-product-bug')!.facts;
const FAILED_AND_OPEN = RELEASE_CASES.find((c) => c.id === 'failed-and-open')!.handoff;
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
    agent: 'release',
    measures: 'release notes a team can decide from in a minute: the decision, why, and who closes what',
    gate: 3.5,
    rubric: [
      { id: 'decision-first', question: 'Does the note open with the decision and the main reason for it?' },
      {
        id: 'every-gate',
        question: 'Is every failed gate given a reason, and every open gate what closes it and who?',
      },
      {
        id: 'grounded',
        question: 'Does every claim come from the gates given, with no invented results, numbers or owners?',
      },
      { id: 'concise', question: 'Is it short enough to read in a minute, with nothing a team would skip?' },
    ],
    cases: RELEASE_CASES.map((c) => ({
      id: c.id,
      task: releaseTask(c.handoff),
      produce: async (ctx) => {
        const note = await noteRelease(c.handoff, {
          model: ctx.model,
          log: ctx.log,
          timeoutMs: ctx.timeoutMs,
        });
        return note.source === 'model'
          ? { text: renderReleaseNote(note) }
          : { reason: note.reason ?? 'the model wrote no note' };
      },
    })),
    calibration: {
      task: releaseTask(FAILED_AND_OPEN),
      good: `# Release 2026.12.17: NO-GO

No-go: the load test misses its p95 threshold and RAG recall@5 is still unmeasured.

## Why it cannot go

- **Load test p95**: p95 is 840 ms against the 500 ms threshold.

## Still open

- **RAG recall@5**: Logesh measures it on the laptop with Ollama.`,
      poor: `# Release 2026.12.17

Most things look fine. Performance could be better and there may be some other checks to look at, but the team should probably be okay to ship after a quick look, maybe next week.`,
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
