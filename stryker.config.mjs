// @ts-check
/**
 * Mutation testing: Stryker changes the code under test one small way at a time (a `<` to `<=`, a
 * condition to `true`, a string to "") and runs the unit tests against each change. A test suite
 * that still passes has missed a bug it should catch. The score is the share of mutants killed.
 *
 * Two targets, where a missed bug costs the most: the self-healing engine (a wrong heal passes a
 * test that should fail) and the triage rules (a wrong label sends a failure to the wrong person).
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
  ],
  coverageAnalysis: 'perTest',
  reporters: ['clear-text', 'progress', 'html', 'json'],
  htmlReporter: { fileName: 'reports/mutation/mutation.html' },
  jsonReporter: { fileName: 'reports/mutation/mutation.json' },
  // First run 61.6%; 75 to 77% after the tests it pointed at (30 Nov; mutants that time out count as
  // caught, and how many do varies). `break` sits under that, so a
  // change that lets bugs through fails the run. Next weak spots: scoring.ts and report.ts.
  thresholds: { high: 85, low: 70, break: 70 },
  tempDirName: '.stryker-tmp',
  concurrency: 4,
  timeoutMS: 10_000,
};
