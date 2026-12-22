// The framework's Playwright configuration: projects per browser, device and special suite, the
// reporters, timeouts and retries, all read from the validated environment.
import { consoleReporter, historyReporter } from '@aiqa/reporting-engine';
import { defineConfig, devices } from '@playwright/test';
import { loadEnv, playwrightGridProjects, playwrightQuarantine, targetUrl } from '@aiqa/shared';
import { version as playwrightVersion } from '@playwright/test/package.json';
import type { Options } from './src/fixtures';

const env = loadEnv();

// Locator and feature labs teach one thing each; running them once, on Chromium, is enough.
// Journeys and smoke tests are the cross-browser suite.
const LABS = [
  '**/locators/**',
  '**/features/**',
  '**/healing/**',
  '**/visual/**',
  '**/ai/**',
  '**/seed.spec.ts',
];
// Lighthouse audits launch their own browser with a debugging port, so they get a dedicated project.
const AUDITS = '**/audits/**';
// UX checks (@aiqa/ux) on the demo sites: one project, Chromium at four widths, not per browser.
const UX = '**/ux/**';
// The Electron app and the browser extension: their own project, on request (PW_DESKTOP=1, set by
// `pnpm test:desktop`), because Electron downloads its own binary and Linux needs a display (xvfb).
const DESKTOP = ['**/desktop/**', '**/extension/**'];
const desktop = process.env.PW_DESKTOP === '1';
// Performance specs read DevTools data (throttling, heap), so they run on Chromium only, in their own
// project, and only on request (PW_PERF=1, set by `pnpm test:perf`, which also passes --workers=1):
// measured alongside the rest of the suite, tests would slow each other down.
const PERF = '**/performance/**';
const perf = process.env.PW_PERF === '1';
// Synthetic probes of the live demo sites, on a schedule (.github/workflows/synthetic.yml, which sets
// PW_SYNTHETIC=1): their own project so a pull request's run never waits on, or fails for, a slow site.
const SYNTHETIC = '**/synthetic/**';
const synthetic = process.env.PW_SYNTHETIC === '1';
const ready = ['setup', 'auth'];

// PW_CHANNEL=chrome (or msedge) runs the "chromium" project in an installed browser
// instead of the bundled one. Handy behind a proxy that blocks browser downloads.
const channel = process.env.PW_CHANNEL || undefined;
// PW_BRANDED_BROWSERS=chrome,msedge adds smoke runs in real Chrome and Edge.
const branded = (process.env.PW_BRANDED_BROWSERS ?? '').split(',').filter(Boolean);
// Flaky quarantine (quarantine.json, @quarantine): left out of the browser projects unless
// AIQA_QUARANTINE=only (the non-blocking quarantine job) or include. Setup projects always run.
const quarantine = playwrightQuarantine('ui');
// AIQA_GRID=browserstack or lambdatest adds the smoke and journey specs in each browser on the
// vendor's grid (docs/cloud-grids.md). Unset, nothing changes.
const grid = playwrightGridProjects(playwrightVersion);

export default defineConfig<Options>({
  testDir: './tests',
  outputDir: './test-results',
  fullyParallel: true,
  forbidOnly: env.CI,
  retries: env.CI ? 2 : 0,
  workers: env.CI ? 4 : undefined,
  timeout: 30_000,
  // Visual baselines are per operating system. On CI only the `visual` job compares them (PW_VISUAL=1):
  // it runs in the same Docker image that created the Linux baselines, so fonts and rendering match.
  ignoreSnapshots: env.CI && !process.env.PW_VISUAL,
  expect: {
    timeout: 7_000,
    // stylePath: CSS applied while every baseline screenshot is taken, to hide what changes on its own
    // (mark such elements data-visual="volatile").
    toHaveScreenshot: { maxDiffPixelRatio: 0.01, stylePath: './tests/visual/screenshot.css' },
  },
  reporter: [
    ...consoleReporter(),
    ['html', { open: 'never' }],
    ['junit', { outputFile: 'test-results/junit.xml' }],
    ['json', { outputFile: 'test-results/results.json' }],
    ['allure-playwright', { resultsDir: 'allure-results' }],
    ...(env.CI ? ([['blob'], ['github']] as const) : []),
    ...historyReporter(),
  ],
  metadata: { product: 'AI-QA-Platform', healMode: env.HEAL_MODE, aiEnabled: env.AI_ENABLED },
  use: {
    baseURL: targetUrl('saucedemo'),
    // SauceDemo marks elements with data-test. Specs for other sites override this with test.use().
    testIdAttribute: 'data-test',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
    actionTimeout: 10_000,
    navigationTimeout: 30_000,
    // PW_WS_ENDPOINT=<the server's ws URL> runs the browsers on a shared Playwright browser server
    // (`playwright run-server`, as in the Kubernetes setup) instead of launching them here.
    // The server must run the same Playwright version as this package. exposeNetwork tunnels the
    // remote browser's localhost traffic back to this machine, so specs that start a local server work.
    ...(process.env.PW_WS_ENDPOINT
      ? { connectOptions: { wsEndpoint: process.env.PW_WS_ENDPOINT, exposeNetwork: '<loopback>' } }
      : {}),
  },
  projects: [
    // Runs first: health-checks every target, then saves a logged-in session ...
    // ... and `cleanup` runs once after everything that needed setup has finished.
    { name: 'setup', testMatch: '**/health.setup.ts', teardown: 'cleanup' },
    { name: 'cleanup', testMatch: '**/cleanup.teardown.ts' },
    { name: 'auth', testMatch: '**/auth.setup.ts', dependencies: ['setup'] },
    {
      name: 'chromium',
      ...quarantine,
      use: { ...devices['Desktop Chrome'], channel },
      dependencies: ready,
      testIgnore: [AUDITS, PERF, UX, SYNTHETIC, ...DESKTOP],
    },
    {
      name: 'firefox',
      ...quarantine,
      use: { ...devices['Desktop Firefox'] },
      dependencies: ready,
      testIgnore: [...LABS, AUDITS, PERF, UX, SYNTHETIC, ...DESKTOP],
    },
    {
      name: 'webkit',
      ...quarantine,
      use: { ...devices['Desktop Safari'] },
      dependencies: ready,
      testIgnore: [...LABS, AUDITS, PERF, UX, SYNTHETIC, ...DESKTOP],
    },
    ...(desktop
      ? [
          {
            // No setup dependency: neither app reaches the demo sites.
            name: 'desktop',
            testMatch: DESKTOP,
            retries: 0,
          },
        ]
      : []),
    {
      name: 'ux',
      use: { ...devices['Desktop Chrome'], channel },
      dependencies: ready,
      testMatch: UX,
      timeout: 90_000,
    },
    {
      name: 'lighthouse',
      use: { ...devices['Desktop Chrome'], channel },
      dependencies: ready,
      testMatch: AUDITS,
      timeout: 120_000,
      retries: 0,
    },
    ...(perf
      ? [
          {
            name: 'perf',
            use: { ...devices['Desktop Chrome'], channel },
            dependencies: ready,
            testMatch: PERF,
            // A retry would hide a slow run; budgets have headroom for network noise instead.
            retries: 0,
          },
        ]
      : []),
    ...(synthetic
      ? [
          {
            // No setup dependency: the probe checks the one site it visits, and nothing else.
            name: 'synthetic',
            use: { ...devices['Desktop Chrome'], channel },
            testMatch: SYNTHETIC,
            // One retry, so a single dropped request does not page anyone; two failures in a row do.
            retries: 1,
          },
        ]
      : []),
    {
      name: 'mobile-chrome',
      use: { ...devices['Pixel 7'] },
      dependencies: ready,
      testMatch: '**/smoke/**',
      ...quarantine,
    },
    {
      name: 'mobile-safari',
      use: { ...devices['iPhone 14'] },
      dependencies: ready,
      testMatch: '**/smoke/**',
      ...quarantine,
    },
    // A tablet: an iPad in WebKit, touch and a portrait viewport between phone and desktop.
    {
      name: 'tablet',
      use: { ...devices['iPad Pro 11'] },
      dependencies: ready,
      testMatch: '**/smoke/**',
      ...quarantine,
    },
    ...grid.map(({ name, browser, connectOptions }) => ({
      name,
      use: {
        ...devices[
          { chromium: 'Desktop Chrome', firefox: 'Desktop Firefox', webkit: 'Desktop Safari' }[browser]
        ],
        connectOptions,
      },
      dependencies: ready,
      testMatch: ['**/smoke/**', '**/journeys/**'],
      // A remote browser is slower to drive than a local one.
      timeout: 60_000,
      ...quarantine,
    })),
    ...branded.map((name) => ({
      name,
      use: { ...devices['Desktop Chrome'], channel: name },
      dependencies: ready,
      testMatch: '**/smoke/**',
      ...quarantine,
    })),
  ],
});
