// Review and evidence for a spec generated from a test case (Phase 11, Sprint A4): the rubric scored
// from exact facts, the judge's scores when a model is set, the new-file patch, and the evidence pack
// with its verdict. The model is scripted; with no model, the rules' scores stand alone.
import { describe, expect, it } from 'vitest';
import {
  approvalVerdict,
  assertionMap,
  formatEvidencePack,
  MemoryRunLog,
  newFileDiff,
  readTestCases,
  reviewGeneratedSpec,
  type ReviewFinding,
  rulesScores,
  specJudgeTask,
  type EvidencePack,
} from '../src';
import { scriptedModel } from './mock';

const CASE = readTestCases(`Title: Add a backpack to the cart
ID: SD-101
Page: https://www.saucedemo.com/inventory.html

Steps:
1. Click "Add to cart" on Sauce Labs Backpack -> the cart badge shows 1
2. Open the cart
   Expected: Sauce Labs Backpack is listed`)[0]!;

const GOOD = `import { expect, test } from '../../../src/fixtures';

test.use({ targetName: 'saucedemo' });

test.describe('Cart', () => {
  test('a shopper sees the backpack in the cart', async ({ loginFlow, inventoryPage, cartPage }) => {
    await loginFlow.loginAs('standard');
    await test.step('1. Click Add to cart on Sauce Labs Backpack', async () => {
      await inventoryPage.addToCart('Sauce Labs Backpack');
      await expect(inventoryPage.cartBadge).toHaveText('1');
    });
    await test.step('2. Open the cart', async () => {
      await inventoryPage.openCart();
      await expect(cartPage.item('Sauce Labs Backpack')).toBeVisible();
    });
  });
});
`;

const FILE = 'packages/playwright-framework/tests/generated/automate/sd-101.spec.ts';

const finding = (section: ReviewFinding['section'], severity: ReviewFinding['severity']): ReviewFinding => ({
  rule: 'r',
  line: 3,
  severity,
  section,
  message: 'a finding for the test',
  source: 'rules',
});

const judged = (score: number) => ({
  answer: {
    scores: ['coverage', 'locators', 'readability', 'independence'].map((criterion) => ({
      criterion,
      score,
      reason: `${criterion} reason`,
    })),
  },
});

describe('the rubric scored from exact facts', () => {
  it('gives full marks to a spec with every expected result checked and no finding', () => {
    const scores = rulesScores(assertionMap(CASE, GOOD), []);
    expect(scores.map((s) => [s.criterion, s.score])).toEqual([
      ['coverage', 5],
      ['locators', 5],
      ['readability', 5],
      ['independence', 5],
    ]);
    expect(scores[0]!.reason).toBe('2 of 2 expected results have an assertion.');
  });

  it('takes points for missing assertions, missing steps and findings in each criterion', () => {
    const code = GOOD.replace("      await expect(inventoryPage.cartBadge).toHaveText('1');\n", '').replace(
      "test.step('2.",
      "test.step('Then",
    );
    const scores = rulesScores(assertionMap(CASE, code), [
      finding('Locators', 'must'),
      finding('Waiting', 'should'),
      finding('Targets', 'should'),
    ]);
    const by = Object.fromEntries(scores.map((s) => [s.criterion, s]));
    // Step 1's body now runs on into the renamed step, so its one expected result still finds an assertion.
    expect(by.coverage).toMatchObject({ score: 3, reason: '1 of 2 expected results have an assertion.' });
    expect(by.locators).toMatchObject({ score: 3, reason: '1 review finding (Locators).' });
    expect(by.readability).toMatchObject({ score: 4, reason: '1 step without its test.step.' });
    expect(by.independence!.score).toBe(3);
  });

  it('scores coverage at 1 when the test case expects nothing', () => {
    const map = { steps: [], expectedTotal: 0, expectedCovered: 0, complete: true };
    expect(rulesScores(map, [])[0]).toMatchObject({ score: 1 });
  });
});

describe('reviewing a generated spec', () => {
  it('scores by the rules with no model and passes a clean spec', async () => {
    const r = await reviewGeneratedSpec(CASE, FILE, GOOD);
    expect(r.review.findings).toEqual([]);
    expect(r).toMatchObject({ scoredBy: 'rules', score: 5, passes: true });
    expect(r.judgement).toMatchObject({ source: 'none', reason: 'no model configured' });
  });

  it("uses the judge's mean when a model scores, and fails a low score", async () => {
    const model = scriptedModel([{ answer: { findings: [] } }, judged(3)]).model;
    const r = await reviewGeneratedSpec(CASE, FILE, GOOD, {
      model: { model, label: 'mock' },
      log: new MemoryRunLog(),
    });
    expect(r).toMatchObject({ scoredBy: 'judge', score: 3, rulesMean: 5, passes: false });
  });

  it('puts every step and the map in the judge task', () => {
    const task = specJudgeTask(CASE, assertionMap(CASE, GOOD));
    expect(task).toContain('1. Click "Add to cart" on Sauce Labs Backpack Expect: the cart badge shows 1');
    expect(task).toContain('2 of 2 expected results have an assertion.');
  });
});

describe('the patch and the evidence pack', () => {
  it('writes the spec as a new file that git apply takes', () => {
    const diff = newFileDiff(FILE, 'line one\nline two\n');
    expect(diff).toBe(
      [
        `diff --git a/${FILE} b/${FILE}`,
        'new file mode 100644',
        '--- /dev/null',
        `+++ b/${FILE}`,
        '@@ -0,0 +1,2 @@',
        '+line one',
        '+line two',
        '',
      ].join('\n'),
    );
  });

  async function pack(run?: EvidencePack['run']): Promise<EvidencePack> {
    return {
      testCase: CASE,
      file: FILE,
      map: assertionMap(CASE, GOOD),
      run,
      review: await reviewGeneratedSpec(CASE, FILE, GOOD),
      diff: newFileDiff(FILE, GOOD),
    };
  }
  const passedRun: EvidencePack['run'] = {
    status: 'passed',
    reason: 'It passed on try 1.',
    tries: [{ n: 1, status: 'passed', action: 'done', evidence: { trace: 'runs/try-1/trace.zip' } }],
  };

  it('is ready only after a passing run with a full map and a passing review', async () => {
    expect(approvalVerdict(await pack())).toMatchObject({ ready: false });
    expect(
      approvalVerdict(await pack({ status: 'bug', reason: 'The cart is empty.', tries: [] })).reason,
    ).toBe('The run did not pass. The cart is empty.');
    expect(approvalVerdict(await pack(passedRun)).ready).toBe(true);
  });

  it('shows the verdict, the map, the run, the scores and the diff', async () => {
    const md = formatEvidencePack(await pack(passedRun), 'pnpm aiqa automate-approve SD-101');
    expect(md).toContain('# Evidence for SD-101: Add a backpack to the cart');
    expect(md).toContain('Ready to approve.');
    expect(md).toContain('To approve: `pnpm aiqa automate-approve SD-101`');
    expect(md).toContain('Expected results with an assertion: 2 of 2.');
    expect(md).toContain('pnpm exec playwright show-trace runs/try-1/trace.zip');
    expect(md).toContain('| coverage | 5 | - | 2 of 2 expected results have an assertion. |');
    expect(md).toContain('```diff\ndiff --git');
  });

  it('leaves out the approve command when the pack is not ready', async () => {
    const md = formatEvidencePack(await pack(), 'pnpm aiqa automate-approve SD-101');
    expect(md).toContain('Not ready to approve. The spec has not been run');
    expect(md).not.toContain('To approve:');
  });

  it('is not ready when another browser failed after Chromium passed, and shows each browser', async () => {
    const browsers: EvidencePack['browsers'] = [
      { browser: 'firefox', status: 'passed', evidence: { trace: 'runs/firefox/trace.zip' } },
      {
        browser: 'webkit',
        status: 'failed',
        error: 'Timed out 5000ms waiting for the cart badge\nmore',
        evidence: {},
      },
    ];
    const withBrowsers = { ...(await pack(passedRun)), browsers };
    expect(approvalVerdict(withBrowsers)).toEqual({
      ready: false,
      reason: 'It passed in Chromium but failed in webkit: Timed out 5000ms waiting for the cart badge',
    });
    const md = formatEvidencePack(withBrowsers);
    expect(md).toContain('## Other browsers');
    expect(md).toContain('| firefox | passed | runs/firefox/trace.zip |');
    expect(md).toContain('| webkit | failed: Timed out 5000ms waiting for the cart badge more | - |');
    expect(approvalVerdict({ ...withBrowsers, browsers: [browsers[0]!] }).ready).toBe(true);
  });
});
