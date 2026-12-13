// @ts-check
/**
 * Mutation testing: Stryker changes the code under test one small way at a time (a `<` to `<=`, a
 * condition to `true`, a string to "") and runs the unit tests against each change. A test suite
 * that still passes has missed a bug it should catch. The score is the share of mutants killed.
 *
 * Three targets, where a missed bug costs the most: the self-healing engine (a wrong heal passes a
 * test that should fail), the triage rules (a wrong label sends a failure to the wrong person) and the
 * RAG search, citation check and evals (a wrong merge or a lax citation check shows a made-up answer).
 *
 *   pnpm test:mutation         the HTML report is reports/mutation/mutation.html
 *
 * @type {import('@stryker-mutator/api/core').PartialStrykerOptions}
 */
export default {
  testRunner: 'vitest',
  vitest: { configFile: 'vitest.mutation.config.ts' },
  plugins: ['@stryker-mutator/vitest-runner'],
  mutate: [
    'packages/self-healing-engine/src/**/*.ts',
    '!packages/self-healing-engine/src/index.ts',
    '!packages/self-healing-engine/src/types.ts',
    'packages/ai-agents/src/triage/rules.ts',
    // 13 Dec, the first run on these five alone: 87.3 % (ask.ts 82 %, the others 88 to 90 %).
    'packages/rag-engine/src/search.ts',
    'packages/rag-engine/src/context.ts',
    'packages/rag-engine/src/ask.ts',
    'packages/rag-engine/src/eval.ts',
    'packages/rag-engine/src/answer-eval.ts',
  ],
  coverageAnalysis: 'perTest',
  reporters: ['clear-text', 'progress', 'html', 'json'],
  htmlReporter: { fileName: 'reports/mutation/mutation.html' },
  jsonReporter: { fileName: 'reports/mutation/mutation.json' },
  // First run 61.6%; 75 to 77% after the tests it pointed at (30 Nov; mutants that time out count as
  // caught, and how many do varies). 2 Dec: scoring.ts 53 → 96 % and report.ts 27 → 100 % after
  // tests that pin each weight and every report line (tests/scoring-weights.test.ts); `break` moved
  // from 70 to 80, so a change that lets bugs through fails the run. The survivors left in
  // scoring.ts are equivalent mutants (a loop bound and a guard that cannot change the result).
  // With the store and similarity tests added the same day: 87.3 % overall (was 77 %).
  thresholds: { high: 85, low: 80, break: 80 },
  tempDirName: '.stryker-tmp',
  concurrency: 4,
  timeoutMS: 10_000,
};
