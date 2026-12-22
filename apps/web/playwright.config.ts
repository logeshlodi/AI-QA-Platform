import path from 'node:path';
import { defineConfig, devices } from '@playwright/test';
import { ADMIN_STATE, VIEWER_STATE } from './tests/e2e/users';

// Not 3000: the stack's Grafana is there (and also answers /healthz).
const PORT = 3200;
const MODEL_PORT = 3299;
const APP_URL = `http://localhost:${PORT}`;
const DATA = path.resolve(__dirname, 'tests', '.fixture-data');

/**
 * The app reads the fixed fixture data set, never the laptop's own history, and answers chat
 * questions with the stub model (tests/fixtures/model-stub.ts), never a real one.
 */
const appEnv = {
  APP_URL,
  SESSION_SECRET: 'test-only-session-secret-0123456789abcdef',
  AIQA_HISTORY_DIR: path.join(DATA, 'history'),
  AIQA_HEAL_DIR: path.join(DATA, 'heals'),
  AIQA_AGENT_LOG: path.join(DATA, 'agents', 'runs.jsonl'),
  AIQA_CHAT_LOG: path.join(DATA, 'agents', 'chat.jsonl'),
  AIQA_QUARANTINE_FILE: path.join(DATA, 'quarantine.json'),
  AIQA_REQUESTS_FILE: path.join(DATA, 'change-requests.json'),
  AIQA_UX_SCORECARD: path.join(DATA, 'ux-scorecard.json'),
  // Release readiness: no load run or mutation report in the fixture set, so both read "not measured".
  AIQA_K6_SUMMARY: path.join(DATA, 'k6-summary.json'),
  AIQA_MUTATION_REPORT: path.join(DATA, 'mutation.json'),
  AIQA_WEB_SETTINGS: path.join(DATA, 'web-settings.json'),
  AIQA_WEB_FLAGS: path.join(DATA, 'web-flags.json'),
  AIQA_RUNS_DIR: path.join(DATA, 'runs'),
  // No aiqa automate requests in the fixture set, so /automate shows the paste box alone.
  AIQA_AUTOMATE_DIR: path.join(DATA, 'automate'),
  // "Ask the docs" on the seeded keyword-only index (tests/fixtures/seed.ts).
  RAG_ENABLED: 'true',
  AIQA_RAG_INDEX: path.join(DATA, 'rag', 'index.db'),
  AGENT_PROVIDER: 'openai-compatible',
  AGENT_BASE_URL: `http://localhost:${MODEL_PORT}/v1`,
  AGENT_MODEL: 'stub',
  AGENT_API_KEY: 'test-only-not-a-key',
};

/**
 * End-to-end, accessibility and AI-feature specs for the web app. Sign-in goes through the stack's
 * real Keycloak (pnpm stack:up, or only Keycloak: docker compose -f infrastructure/docker/stack.compose.yml up -d --wait keycloak).
 */
export default defineConfig({
  testDir: './tests/e2e',
  globalSetup: './tests/e2e/global-setup.ts',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  // Allure results go into the merged report of every suite (pnpm report:allure).
  reporter: process.env.CI
    ? [['list'], ['html', { open: 'never' }], ['allure-playwright', { resultsDir: 'allure-results' }]]
    : [['list'], ['allure-playwright', { resultsDir: 'allure-results' }]],
  // Whole-page screenshots (visual.spec.ts): Linux baselines from Playwright's image, so off unless
  // PW_VISUAL=1, as in the dashboard package and the UI suite.
  // One folder per project, so Chromium, Firefox and WebKit each keep their own baselines.
  snapshotPathTemplate: '{testDir}/__screenshots__/{projectName}/{testFilePath}/{arg}{ext}',
  grepInvert: process.env.PW_VISUAL ? undefined : /@visual/,
  expect: { toHaveScreenshot: { maxDiffPixelRatio: 0.01, animations: 'disabled', caret: 'hide' } },
  use: {
    baseURL: APP_URL,
    trace: 'retain-on-failure',
    // Only for machines that cannot download Playwright's browser build; unset everywhere else.
    launchOptions: process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {},
  },
  projects: [
    { name: 'sign-in', testMatch: /auth\.setup\.ts/, use: { ...devices['Desktop Chrome'] } },
    {
      // Specs that sign in and out themselves start with no session.
      name: 'auth',
      testMatch: /(auth|saml)\.spec\.ts/,
      use: { ...devices['Desktop Chrome'] },
    },
    {
      // Keycloak's password e-mail, caught by Mailpit (start it beside Keycloak). No session needed.
      name: 'email',
      testMatch: /email\.spec\.ts/,
      use: { ...devices['Desktop Chrome'] },
    },
    {
      // Downloads and the export e-mail, each file held against its baseline. Needs Mailpit too.
      name: 'exports',
      testMatch: /exports\.spec\.ts/,
      dependencies: ['sign-in'],
      use: { ...devices['Desktop Chrome'], storageState: VIEWER_STATE },
    },
    {
      name: 'flags',
      testMatch: /flags\.spec\.ts/,
      dependencies: ['sign-in'],
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'explore',
      testMatch: /explore\.spec\.ts/,
      dependencies: ['sign-in'],
      use: { ...devices['Desktop Chrome'], storageState: VIEWER_STATE },
    },
    {
      name: 'usability',
      testMatch: /usability\.spec\.ts/,
      dependencies: ['sign-in'],
      use: { ...devices['Desktop Chrome'], storageState: VIEWER_STATE },
    },
    {
      name: 'dashboard',
      testMatch: /(dashboard|a11y|chat|clock|workflows|automate)\.spec\.ts/,
      dependencies: ['sign-in'],
      use: { ...devices['Desktop Chrome'], storageState: VIEWER_STATE },
    },
    {
      // UX in depth (@aiqa/ux): four widths, both themes, keyboard, zoom, text spacing, pseudo-locale, RTL.
      name: 'ux',
      testMatch: /ux\.spec\.ts/,
      dependencies: ['sign-in'],
      use: { ...devices['Desktop Chrome'], storageState: VIEWER_STATE },
    },
    // Whole pages against Linux baselines in Chromium, Firefox and WebKit (made in Playwright's image).
    ...(
      [
        ['visual', 'Desktop Chrome'],
        ['visual-firefox', 'Desktop Firefox'],
        ['visual-webkit', 'Desktop Safari'],
      ] as const
    ).map(([name, device]) => ({
      name,
      testMatch: /visual\.spec\.ts/,
      dependencies: ['sign-in'],
      use: { ...devices[device], viewport: { width: 1280, height: 800 }, storageState: VIEWER_STATE },
    })),
    {
      // Last: it changes the chat settings (writes off and on), which the chat specs read.
      name: 'admin',
      testMatch: /admin\.spec\.ts/,
      dependencies: ['sign-in', 'dashboard'],
      use: { ...devices['Desktop Chrome'], storageState: ADMIN_STATE },
    },
    {
      // After admin: these compare the settings file before and after an attack, so nothing else may
      // change it meanwhile.
      name: 'security',
      testMatch: /security\.spec\.ts/,
      dependencies: ['sign-in', 'admin'],
      use: { ...devices['Desktop Chrome'], storageState: ADMIN_STATE },
    },
    {
      // Last of all: two people at once (a viewer and an admin), changing the quarantine list and
      // putting it back, so nothing before it sees the change.
      name: 'multi-user',
      testMatch: /multi-user\.spec\.ts/,
      dependencies: ['sign-in', 'security'],
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: [
    {
      command: 'pnpm model-stub',
      url: `http://localhost:${MODEL_PORT}/health`,
      env: { MODEL_STUB_PORT: String(MODEL_PORT) },
      reuseExistingServer: false,
      timeout: 30_000,
    },
    {
      // PW_WEB_DEV=1 runs next dev (fast edits); otherwise a production build, as CI does.
      command: process.env.PW_WEB_DEV
        ? `pnpm seed && pnpm exec next dev --port ${PORT}`
        : `pnpm seed && pnpm exec next build && pnpm exec next start --port ${PORT}`,
      url: `${APP_URL}/healthz`,
      env: appEnv,
      // Never reuse: a different app on the port (Grafana once was) must fail loudly, not be tested.
      reuseExistingServer: false,
      timeout: 180_000,
    },
  ],
});
