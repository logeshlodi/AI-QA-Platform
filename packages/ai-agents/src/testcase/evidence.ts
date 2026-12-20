// Review and evidence (Phase 11, Sprint A4): the last step before a person approves a spec generated
// from a test case. The review agent checks the spec against CONTRIBUTING's standards (the same rules
// the playwright-spec-review skill starts from), then the spec is scored on four criteria. The score
// is worked out from exact facts first (the step-to-assertion map and the review findings), so it
// exists with AI off; when a model is set, a judge scores the same criteria too and its mean is the
// one shown. Everything a person needs to decide goes into one evidence pack: the test case, the
// step-to-assertion map, the run, the review and the diff. Nothing here writes to the repository.
import { type Criterion, type CriterionScore, judge, type Judgement } from '../judge';
import { type FileReview, reviewSpec, type ReviewOptions } from '../review/agent';
import type { ReviewFinding, ReviewSection } from '../review/rules';
import { type AssertionMap, assertionMap, formatAssertionMap } from './assertions';
import { type BrowserRun, failedBrowser } from './browsers';
import type { RunFixResult } from './run-fix';
import type { TestCase } from './schema';

/** What the spec is scored on: the plan's four criteria, each a question with a yes at 5. */
export const SPEC_RUBRIC: readonly Criterion[] = [
  {
    id: 'coverage',
    question:
      'Does every expected result in the test case have an assertion that checks it, on what the user sees?',
  },
  {
    id: 'locators',
    question:
      'Are elements reached through page objects or user-facing locators (role and name, label, text) rather than CSS or XPath?',
  },
  {
    id: 'readability',
    question:
      'Does each test.step read as the test case step it automates, with a title a tester would recognise?',
  },
  {
    id: 'independence',
    question:
      'Does the test run alone and in any order, with its own data, waiting on named conditions only?',
  },
];

/** The lowest mean score (1 to 5) a spec may have and still be offered for approval. */
export const SPEC_REVIEW_GATE = 4;

/** Which review sections count against which criterion. Coverage comes from the assertion map. */
const SECTIONS: Record<'locators' | 'readability' | 'independence', ReviewSection[]> = {
  locators: ['Locators'],
  readability: ['Structure', 'Titles'],
  independence: ['Independence', 'Waiting', 'Targets'],
};

/** A must-fix costs two points, a should one, a consider half: one blocking finding cannot score 4. */
const COST: Record<ReviewFinding['severity'], number> = { must: 2, should: 1, consider: 0.5 };

const clamp = (n: number) => Math.min(5, Math.max(1, Math.round(n)));
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/**
 * The rubric scored from exact facts: coverage from the share of expected results with an assertion,
 * the other criteria from five points less the cost of the review findings in their sections (a step
 * missing its test.step counts against readability). Always one score per criterion, in rubric order.
 */
export function rulesScores(map: AssertionMap, findings: readonly ReviewFinding[]): CriterionScore[] {
  const coverage: CriterionScore =
    map.expectedTotal === 0
      ? { criterion: 'coverage', score: 1, reason: 'The test case has no expected result to check.' }
      : {
          criterion: 'coverage',
          score: clamp(1 + (4 * map.expectedCovered) / map.expectedTotal),
          reason: `${map.expectedCovered} of ${map.expectedTotal} expected results have an assertion.`,
        };
  const missingSteps = map.steps.filter((s) => !s.found).length;
  const others = (Object.keys(SECTIONS) as (keyof typeof SECTIONS)[]).map((criterion): CriterionScore => {
    const hits = findings.filter((f) => SECTIONS[criterion].includes(f.section));
    const extra = criterion === 'readability' ? missingSteps : 0;
    const cost = hits.reduce((sum, f) => sum + COST[f.severity], 0) + extra;
    const parts = [
      ...(hits.length
        ? [`${plural(hits.length, 'review finding')} (${SECTIONS[criterion].join(', ')})`]
        : []),
      ...(extra ? [`${plural(extra, 'step')} without its test.step`] : []),
    ];
    return {
      criterion,
      score: clamp(5 - cost),
      reason: parts.length
        ? `${parts.join(' and ')}.`
        : `No review finding in ${SECTIONS[criterion].join(', ')}.`,
    };
  });
  return [coverage, ...others];
}

const mean = (scores: readonly CriterionScore[]) =>
  Math.round((scores.reduce((sum, s) => sum + s.score, 0) / Math.max(1, scores.length)) * 100) / 100;

export interface SpecReview {
  review: FileReview;
  /** The rubric scored from the map and the findings; there with AI off. */
  rules: CriterionScore[];
  rulesMean: number;
  /** The judge's scores, or source "none" with the reason when no model scored. */
  judgement: Judgement;
  /** The score shown: the judge's mean when there is one, else the rules' mean. */
  score: number;
  scoredBy: 'judge' | 'rules';
  /** At or above the gate, with no must-fix finding. */
  passes: boolean;
}

/** The judge's task: the test case as written and the map of what each step checks. */
export function specJudgeTask(tc: TestCase, map: AssertionMap): string {
  const steps = tc.steps.map((s) => {
    const expected = s.expected.length ? ` Expect: ${s.expected.join('; ')}` : '';
    return `${s.n}. ${s.action}${s.data ? ` (data: ${s.data})` : ''}${expected}`;
  });
  return [
    `Automate this manual test case as one Playwright spec in the repository's style.`,
    `Test case: ${tc.title}`,
    ...(tc.preconditions.length ? [`Before: ${tc.preconditions.join('; ')}`] : []),
    ...steps,
    ...(tc.expected.length ? [`Expected at the end: ${tc.expected.join('; ')}`] : []),
    '',
    `Step-to-assertion map: ${map.expectedCovered} of ${map.expectedTotal} expected results have an assertion.`,
  ].join('\n');
}

/**
 * Reviews a generated spec and scores it. The review agent runs first (rules, then the model when
 * one is set); the judge runs only with a model, and only its mean replaces the rules' mean.
 */
export async function reviewGeneratedSpec(
  tc: TestCase,
  file: string,
  code: string,
  options: ReviewOptions = {},
): Promise<SpecReview> {
  const map = assertionMap(tc, code);
  const review = await reviewSpec(file, code, options);
  const rules = rulesScores(map, review.findings);
  const rulesMean = mean(rules);
  const judgement: Judgement =
    options.useModel === false || !options.model?.model
      ? { scores: [], source: 'none', reason: 'no model configured' }
      : await judge(specJudgeTask(tc, map), code, SPEC_RUBRIC, options);
  const byJudge = judgement.source === 'model' && judgement.mean !== undefined;
  const score = byJudge ? judgement.mean! : rulesMean;
  return {
    review,
    rules,
    rulesMean,
    judgement,
    score,
    scoredBy: byJudge ? 'judge' : 'rules',
    passes: score >= SPEC_REVIEW_GATE && !review.findings.some((f) => f.severity === 'must'),
  };
}

/**
 * A patch that adds the spec as a new file, with its path from the repository root, so that
 * `git apply` takes it as it is.
 */
export function newFileDiff(file: string, code: string): string {
  const text = code.endsWith('\n') ? code : `${code}\n`;
  const lines = text.slice(0, -1).split('\n');
  return [
    `diff --git a/${file} b/${file}`,
    'new file mode 100644',
    '--- /dev/null',
    `+++ b/${file}`,
    `@@ -0,0 +1,${lines.length} @@`,
    ...lines.map((l) => `+${l}`),
    '',
  ].join('\n');
}

/** Everything a person reads before approving a generated spec. */
export interface EvidencePack {
  testCase: TestCase;
  /** Where the spec goes, from the repository root. */
  file: string;
  map: AssertionMap;
  /** What the run and fix loop did; absent when the spec was not run. */
  run?: Pick<RunFixResult, 'status' | 'reason' | 'tries'>;
  /** The runs in Firefox and WebKit after Chromium passed (`--browsers`); absent when none was asked for. */
  browsers?: BrowserRun[];
  review: SpecReview;
  diff: string;
}

/** Whether the pack may be approved, and if not, why, in one sentence. */
export function approvalVerdict(pack: Pick<EvidencePack, 'run' | 'review' | 'map' | 'browsers'>): {
  ready: boolean;
  reason: string;
} {
  if (!pack.run) return { ready: false, reason: 'The spec has not been run: run it with --run first.' };
  if (pack.run.status !== 'passed')
    return { ready: false, reason: `The run did not pass. ${pack.run.reason}` };
  const other = failedBrowser(pack.browsers);
  if (other)
    return {
      ready: false,
      reason: `It passed in Chromium but failed in ${other.browser}: ${(other.error ?? 'no error was reported').split('\n')[0]}`,
    };
  if (!pack.map.complete)
    return {
      ready: false,
      reason: `Only ${pack.map.expectedCovered} of ${pack.map.expectedTotal} expected results have an assertion.`,
    };
  const must = pack.review.review.findings.filter((f) => f.severity === 'must').length;
  if (must) return { ready: false, reason: `The review has ${plural(must, 'must-fix finding')}.` };
  if (!pack.review.passes)
    return {
      ready: false,
      reason: `The review score is ${pack.review.score}, below the gate of ${SPEC_REVIEW_GATE}.`,
    };
  return { ready: true, reason: 'It passed its run and its review: it is ready for your approval.' };
}

const cell = (text: string) => text.replaceAll('\\', '\\\\').replaceAll('|', '\\|').replaceAll('\n', ' ');

/** The evidence pack as Markdown, verdict first and the diff last. */
export function formatEvidencePack(pack: EvidencePack, approveCommand?: string): string {
  const verdict = approvalVerdict(pack);
  const tc = pack.testCase;
  const out = [
    `# Evidence for ${tc.id}: ${tc.title}`,
    '',
    `${verdict.ready ? 'Ready to approve' : 'Not ready to approve'}. ${verdict.reason}`,
  ];
  if (verdict.ready && approveCommand) out.push('', `To approve: \`${approveCommand}\``);

  out.push('', '## Test case', '', `Read from ${tc.source}: ${tc.steps.length} step(s). See testcase.md.`);
  out.push('', '## Step-to-assertion map', '', formatAssertionMap(pack.map));

  out.push('', '## Run', '');
  if (!pack.run) out.push('Not run.');
  else {
    out.push(pack.run.reason, '', '| Try | Result | Evidence |', '| --- | ------ | -------- |');
    for (const t of pack.run.tries) {
      const files = [t.evidence.trace, t.evidence.video, t.evidence.screenshot].filter(Boolean).join('<br>');
      out.push(`| ${t.n} | ${t.status}${t.error ? `: ${cell(t.error)}` : ''} | ${cell(files) || '-'} |`);
    }
    const trace = pack.run.tries.at(-1)?.evidence.trace;
    if (trace) out.push('', `Open the last trace with: \`pnpm exec playwright show-trace ${trace}\``);
  }
  if (pack.browsers?.length) {
    out.push(
      '',
      '## Other browsers',
      '',
      '| Browser | Result | Evidence |',
      '| ------- | ------ | -------- |',
    );
    for (const b of pack.browsers) {
      const files = [b.evidence.trace, b.evidence.video, b.evidence.screenshot].filter(Boolean).join('<br>');
      out.push(
        `| ${b.browser} | ${b.status}${b.error ? `: ${cell(b.error)}` : ''} | ${cell(files) || '-'} |`,
      );
    }
  }

  const r = pack.review;
  out.push(
    '',
    '## Review',
    '',
    `Score ${r.score} of 5 (scored by ${r.scoredBy === 'judge' ? 'the judge model' : 'the rules, with no model'}; the gate is ${SPEC_REVIEW_GATE}).`,
    '',
    '| Criterion | Rules | Judge | Why |',
    '| --------- | ----- | ----- | --- |',
  );
  for (const s of r.rules) {
    const j = r.judgement.scores.find((x) => x.criterion === s.criterion);
    out.push(`| ${s.criterion} | ${s.score} | ${j ? j.score : '-'} | ${cell(j ? j.reason : s.reason)} |`);
  }
  if (r.judgement.source === 'none' && r.judgement.reason && r.judgement.reason !== 'no model configured')
    out.push('', `The judge gave no score: ${r.judgement.reason}.`);
  out.push('');
  if (r.review.findings.length === 0) out.push('The review found nothing to change.');
  else
    for (const f of r.review.findings)
      out.push(
        `- ${f.severity} · line ${f.line} · ${f.section} (${f.source === 'rules' ? f.rule : `model: ${f.rule}`}): ${f.message}`,
      );

  out.push('', '## Diff', '', '```diff', pack.diff.trimEnd(), '```', '');
  return out.join('\n');
}
