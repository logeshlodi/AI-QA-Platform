// What the test case to automation eval measures (Phase 11, Sprint A4), kept apart from running it:
// the CLI runs each labelled case through the whole pipeline (read, map, generate, check, run and fix,
// review) on the laptop's model and browser, and hands each outcome here. This file turns them into
// the numbers the plan tracks nightly (first-time pass rate, success within three tries, review score,
// minutes and tokens per case) and the roadmap's gate: 15 of the 20 reach an approvable spec with no
// hand edits. It also holds the judge's calibration pair for the spec rubric, so a judge that cannot
// tell a good spec from a poor one is caught before its scores count.
import type { AgentCallOptions } from '../agent-call';
import { judge, judgeIsDiscriminating } from '../judge';
import type { AgentRunRecord, RunLog } from '../log';
import { assertionMap } from '../testcase/assertions';
import { SPEC_REVIEW_GATE, SPEC_RUBRIC, specJudgeTask } from '../testcase/evidence';
import { readTestCases } from '../testcase/index';
import type { TestCase } from '../testcase/schema';
import { AUTOMATE_EVAL_CASES } from './automate-cases';

/** Cases that must reach an approvable spec, of the 20 (the roadmap's gate). */
export const AUTOMATE_EVAL_GATE = 15;

/**
 * Where a case's pipeline ended: `not started` when the eval's time budget ran out first, `error` when
 * something threw (a site down, a browser missing), otherwise the stage it stopped at or `ready`.
 */
export type AutomateEvalStage = 'not started' | 'error' | 'map' | 'generate' | 'run' | 'review' | 'ready';

/** One labelled case after the pipeline, as the CLI saw it. */
export interface AutomateEvalOutcome {
  id: string;
  /** The last stage it reached: `ready` means the evidence pack offers approval. */
  stage: AutomateEvalStage;
  /** Runs of the spec in the browser, the first included; 0 when it never ran. */
  runs: number;
  /** How the run and fix loop ended, when the spec ran. */
  runStatus?: 'passed' | 'bug' | 'stopped';
  /** The review score, 1 to 5, when the spec was reviewed. */
  score?: number;
  scoredBy?: 'judge' | 'rules';
  minutes: number;
  /** Tokens sent and received for this case, over every model call. */
  tokens: number;
  /** One sentence: why it stopped where it did, or that it is ready. */
  reason: string;
}

export interface AutomateEvalSummary {
  total: number;
  /** Cases whose evidence pack offers approval: no hand edit was needed. */
  ready: number;
  gate: number;
  /** Ready cases reached the gate and, when a judge scored, the judge passed its calibration. */
  passed: boolean;
  /** Share of cases whose spec passed on its first run. */
  firstTimePass: number;
  /** Share of cases whose spec passed within three runs. */
  withinThree: number;
  /** Mean review score of the cases that were reviewed; undefined when none was. */
  meanScore?: number;
  minutesPerCase: number;
  tokensPerCase: number;
  /** Whether the judge told the good sample from the poor one; undefined when no judge scored. */
  judgeTrusted?: boolean;
}

const round = (n: number, places = 2) => Math.round(n * 10 ** places) / 10 ** places;

/** The nightly numbers and the gate, from each case's outcome. */
/**
 * Minutes a case needs at least, before any case has been timed: one generation that runs to the
 * nightly's 10-minute call limit, then its checks and runs in Chromium.
 */
export const AUTOMATE_CASE_RESERVE_MIN = 15;

/**
 * Whether there is time to start another case. The budget is checked only between cases, so a case
 * started just before it ran out could outlast the stage (build 26, 18 Dec: started at 79 of 80
 * minutes, killed at 90, and the build aborted). So a case starts only if the longest case so far, or
 * the reserve when that is longer, still fits.
 */
export function timeForAnotherCase(elapsedMin: number, budgetMin: number, longestCaseMin: number): boolean {
  return elapsedMin + Math.max(longestCaseMin, AUTOMATE_CASE_RESERVE_MIN) <= budgetMin;
}

export function summariseAutomateEval(
  outcomes: readonly AutomateEvalOutcome[],
  options: { gate?: number; judgeTrusted?: boolean } = {},
): AutomateEvalSummary {
  const total = outcomes.length;
  const gate = options.gate ?? AUTOMATE_EVAL_GATE;
  const ready = outcomes.filter((o) => o.stage === 'ready').length;
  const share = (n: number) => (total ? round(n / total) : 0);
  const passedRun = outcomes.filter((o) => o.runStatus === 'passed');
  const scores = outcomes.flatMap((o) => (o.score === undefined ? [] : [o.score]));
  const byJudge = outcomes.some((o) => o.scoredBy === 'judge');
  // A judge that failed its calibration proves nothing, so its scores cannot carry the gate.
  const judgeOk = !byJudge || options.judgeTrusted !== false;
  return {
    total,
    ready,
    gate,
    passed: ready >= gate && judgeOk,
    firstTimePass: share(passedRun.filter((o) => o.runs === 1).length),
    withinThree: share(passedRun.filter((o) => o.runs <= 3).length),
    meanScore: scores.length ? round(scores.reduce((a, b) => a + b, 0) / scores.length) : undefined,
    minutesPerCase: total ? round(outcomes.reduce((a, o) => a + o.minutes, 0) / total, 1) : 0,
    tokensPerCase: total ? Math.round(outcomes.reduce((a, o) => a + o.tokens, 0) / total) : 0,
    judgeTrusted: byJudge ? options.judgeTrusted : undefined,
  };
}

const pct = (share: number) => `${Math.round(share * 100)}%`;

/** The eval's result for the console and the nightly log: the gate first, then one line per case. */
export function formatAutomateEval(s: AutomateEvalSummary, outcomes: readonly AutomateEvalOutcome[]): string {
  const lines = [
    `automate: ${s.ready} of ${s.total} ready to approve with no hand edits, gate ${s.gate} ${s.passed ? 'passed' : 'NOT reached'}`,
    `  first-time pass ${pct(s.firstTimePass)}, passed within three runs ${pct(s.withinThree)}, review score ${s.meanScore ?? '-'} of 5`,
    `  ${s.minutesPerCase} min and ${s.tokensPerCase} tokens per case`,
  ];
  if (s.judgeTrusted === false)
    lines.push('  The judge failed its calibration: its review scores prove nothing tonight.');
  for (const o of outcomes)
    lines.push(
      `  ${o.id}: ${o.stage}${o.runs ? `, ${o.runs} run(s)` : ''}${o.score === undefined ? '' : `, score ${o.score}`}. ${o.reason}`,
    );
  return lines.join('\n');
}

/**
 * A run log that adds up the tokens of every model call written to it, and passes each record on.
 * The eval reads `tokens` after each case and calls `reset` before the next.
 */
export class TokenCountingLog implements RunLog {
  tokens = 0;
  constructor(private readonly inner?: RunLog) {}
  write(record: AgentRunRecord): void {
    this.tokens += (record.tokens?.input ?? 0) + (record.tokens?.output ?? 0);
    this.inner?.write(record);
  }
  read(limit?: number): AgentRunRecord[] {
    return this.inner?.read(limit) ?? [];
  }
  reset(): void {
    this.tokens = 0;
  }
}

/**
 * The judge's calibration for the spec rubric: two hand-written specs for labelled case SD-E06. The
 * good one follows the repository's style and asserts both expected results; the poor one uses CSS
 * selectors and a fixed wait, asserts nothing the test case expects, and never signs in. A judge must
 * score the good one at the review gate or above and the poor one below it.
 */
export const SPEC_CALIBRATION = {
  caseId: 'SD-E06',
  good: `import { expect, test } from '../../../src/fixtures';

// Generated from test case SD-E06: Removing the only item empties the cart badge.
test.use({ targetName: 'saucedemo' });

test('removing the only item empties the cart badge @regression', async ({ loginFlow, inventoryPage }) => {
  await loginFlow.loginAs('standard');
  await test.step('1. Click "Add to cart" on Sauce Labs Bike Light', async () => {
    await inventoryPage.addToCart('Sauce Labs Bike Light');
    await expect(inventoryPage.header.cartBadge).toHaveText('1');
  });
  await test.step('2. Click "Remove" on Sauce Labs Bike Light', async () => {
    await inventoryPage.card('Sauce Labs Bike Light').remove.click();
    await expect(inventoryPage.header.cartBadge).toBeHidden();
  });
});
`,
  poor: `import { test } from '@playwright/test';

test('test 1', async ({ page }) => {
  await page.click('#add-to-cart-sauce-labs-bike-light');
  await page.waitForTimeout(3000);
  await page.click('.inventory_item:nth-child(2) button');
  console.log('done');
});
`,
};

/** The test case the calibration specs were written for, read the way the pipeline reads it. */
export function specCalibrationCase(): TestCase {
  const labelled = AUTOMATE_EVAL_CASES.find((c) => c.id === SPEC_CALIBRATION.caseId);
  if (!labelled) throw new Error(`The calibration case ${SPEC_CALIBRATION.caseId} is not in the eval cases.`);
  const [tc] = readTestCases(labelled.text, { source: labelled.source });
  if (!tc) throw new Error(`The calibration case ${SPEC_CALIBRATION.caseId} reads as no test case.`);
  return tc;
}

/**
 * Asks the judge to score both calibration specs, each with the task the pipeline would give it (the
 * test case and that spec's step-to-assertion map). Trusted when the good one reaches the review gate,
 * the poor one does not, and they are at least a point apart, as the quality evals require.
 */
export async function calibrateSpecJudge(
  options: AgentCallOptions,
): Promise<{ good?: number; poor?: number; trusted: boolean; reason?: string }> {
  const tc = specCalibrationCase();
  const score = (code: string) =>
    judge(specJudgeTask(tc, assertionMap(tc, code)), code, SPEC_RUBRIC, options);
  const good = await score(SPEC_CALIBRATION.good);
  const poor = await score(SPEC_CALIBRATION.poor);
  if (good.mean === undefined || poor.mean === undefined)
    return { good: good.mean, poor: poor.mean, trusted: false, reason: good.reason ?? poor.reason };
  return {
    good: good.mean,
    poor: poor.mean,
    trusted: judgeIsDiscriminating(good.mean, poor.mean, SPEC_REVIEW_GATE),
  };
}
