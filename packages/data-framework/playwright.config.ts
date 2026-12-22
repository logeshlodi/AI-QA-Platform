// Playwright configuration for the data suites: no browser, Playwright's runner pointed at
// databases and brokers.
import { consoleReporter, historyReporter } from '@aiqa/reporting-engine';
import { defineConfig } from '@playwright/test';
import { loadEnv } from '@aiqa/shared';
import { readEnvironments, type Environment } from './src/environments';

const env = loadEnv();

/** No browser here: Playwright's runner, fixtures, retries and reports, pointed at a database and a broker. */
export default defineConfig<object, { environment: Environment }>({
  testDir: './tests',
  // Snapshots here are redacted JSON, the same on every platform, so the path has no platform suffix.
  snapshotPathTemplate: '{testDir}/__snapshots__/{testFilePath}/{arg}{ext}',
  fullyParallel: true,
  forbidOnly: env.CI,
  retries: env.CI ? 1 : 0,
  timeout: 30_000,
  expect: { timeout: 15_000 },
  reporter: [
    ...consoleReporter(),
    ['html', { open: 'never' }],
    ['junit', { outputFile: 'test-results/junit.xml' }],
    ['allure-playwright', { resultsDir: 'allure-results' }],
    ...historyReporter(),
  ],
  projects: [
    { name: 'stack', testMatch: /setup\/.*\.setup\.ts/ },
    // tests/unit holds vitest tests of the framework's own helpers; Playwright must not load them.
    {
      name: 'data',
      dependencies: ['stack'],
      testIgnore: [/setup\//, /environments\//, /faults\//, /rotation\//, /unit\//],
    },
    // Faults put on the order service's own links reach every request it handles, so they wait for
    // the rest of the data suites and run one test at a time. fullyParallel: false only keeps the
    // tests of one file in order; workers: 1 also stops two files running at once (an open payment
    // circuit rejected the orders of the Postgres fault specs when they did).
    // Realm-wide refresh-token rotation, switched on only by `pnpm test:rotation` (rotation-check.mjs);
    // these skip unless it is on, and never run beside the other suites.
    {
      name: 'rotation',
      testMatch: /rotation\/.*\.spec\.ts/,
      fullyParallel: false,
      workers: 1,
    },
    {
      name: 'faults',
      dependencies: ['data'],
      testMatch: /faults\/.*\.spec\.ts/,
      fullyParallel: false,
      workers: 1,
    },
    // `pnpm test:matrix`: the environment smoke, once per environment, all in this one run.
    ...(process.env.AIQA_MATRIX
      ? readEnvironments().map((environment) => ({
          name: `env-${environment.name}`,
          testMatch: /environments\/.*\.spec\.ts/,
          use: { environment },
        }))
      : []),
  ],
});
