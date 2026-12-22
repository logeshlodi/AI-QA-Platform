// The lint rules for the whole repository, read by ESLint: TypeScript rules and which packages may
// import what.
import tseslint from 'typescript-eslint';
import playwright from 'eslint-plugin-playwright';
import reactHooks from 'eslint-plugin-react-hooks';

const noImport = (names, message) => ({
  'no-restricted-imports': ['error', { paths: names.map((name) => ({ name, message })) }],
});

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '.pnpm-store/**',
      '**/playwright-report/**',
      '**/.features-gen/**',
      '**/test-results/**',
      '**/allure-*/**',
      '**/.aiqa/**',
      '**/.next/**',
      'apps/documentation/dist/**',
      'apps/documentation/.astro/**',
      '**/next-env.d.ts',
      'apps/vscode-extension/out/**',
      'apps/vscode-extension/dist/**',
      'apps/vscode-extension/.vscode-test/**',
      'reports/mutation/**',
      'reports/coverage/**',
      // load-test results and the Gatling and JMeter HTML reports (generated, git-ignored)
      'packages/load-tests/results/**',
      'packages/load-tests/compare/gatling/target/**',
      // pnpm report:allure and report:hub output (generated, git-ignored)
      'reports/allure/**',
      'reports/hub/**',
      '.stryker-tmp/**',
    ],
  },
  ...tseslint.configs.recommended,
  {
    // Architecture boundary: shared knows nothing about Playwright.
    files: ['packages/shared/**/*.ts'],
    rules: noImport(
      ['@playwright/test', 'playwright', 'playwright-core'],
      'shared must not import Playwright.',
    ),
  },
  {
    // Architecture boundary: engines stay runnable without the test runner.
    files: [
      'packages/ai-engine/**/*.ts',
      'packages/self-healing-engine/**/*.ts',
      'packages/reporting-engine/**/*.ts',
      'packages/test-data-engine/**/*.ts',
    ],
    // reporting-engine may import the reporter *types* (@playwright/test/reporter) but not the runner itself.
    rules: noImport(['@playwright/test'], 'Engines must not import the test runner.'),
  },
  {
    files: [
      'packages/playwright-framework/tests/**/*.ts',
      'packages/api-framework/tests/**/*.ts',
      'packages/data-framework/tests/**/*.ts',
      'packages/mobile-framework/tests/**/*.spec.ts',
      'packages/mobile-framework/tests/setup/**/*.ts',
      'packages/dashboard/tests/**/*.ts',
      'apps/web/tests/e2e/**/*.ts',
      // Lab solutions are model answers, so they meet the rules; the exercises break them on purpose.
      'packages/examples/labs/**/solution.spec.ts',
      // The five login styles are model code too.
      'packages/examples/styles/**/*.ts',
    ],
    // The data framework's unit tests run in vitest, not Playwright.
    ignores: ['packages/data-framework/tests/unit/**'],
    ...playwright.configs['flat/recommended'],
    rules: {
      ...playwright.configs['flat/recommended'].rules,
      // The house rules, as errors (docs/playwright-patterns.md): no fixed waits, no focused or paused
      // tests, web-first assertions, and locators users can see (role, label, text, test id).
      'playwright/no-wait-for-timeout': 'error',
      'playwright/no-wait-for-selector': 'error',
      'playwright/no-networkidle': 'error',
      'playwright/no-focused-test': 'error',
      'playwright/no-page-pause': 'error',
      'playwright/no-element-handle': 'error',
      'playwright/no-eval': 'error',
      'playwright/no-force-option': 'error',
      'playwright/prefer-web-first-assertions': 'error',
      'playwright/prefer-locator': 'error',
      'playwright/prefer-native-locators': 'error',
      // A CSS or XPath selector only with a reason on the line before (an XSS probe, a structural check
      // no role describes); body is fine for whole-page snapshots.
      'playwright/no-raw-locators': ['error', { allowed: ['body'] }],
      // These specs teach skip, conditions and counts on purpose.
      'playwright/no-skipped-test': 'off',
      'playwright/no-conditional-in-test': 'off',
      'playwright/prefer-to-have-count': 'off',
      'playwright/consistent-spacing-between-blocks': 'off',
      'playwright/expect-expect': [
        'error',
        { assertFunctionNames: ['expect', 'expectList', 'expectSchema', 'expectToMatch', 'expectRefused'] },
      ],
    },
  },
  {
    // Fixture architecture (docs/fixtures.md): a spec takes `test` and `expect` from its package's
    // fixtures, which carry the options, worker resources, auto checks and roles, never straight from
    // the runner. Type imports are fine. The teaching labs, AI, healing and reporting specs are exempt.
    files: [
      'packages/playwright-framework/tests/{journeys,smoke,visual,data,generated,performance,audits}/**/*.ts',
      'packages/data-framework/tests/**/*.spec.ts',
      'packages/api-framework/tests/**/*.spec.ts',
    ],
    rules: {
      '@typescript-eslint/no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '@playwright/test',
              importNames: ['test'],
              allowTypeImports: true,
              message: "Import test from the package's fixtures (docs/fixtures.md).",
            },
          ],
        },
      ],
    },
  },
  {
    // Teaching and self-healing specs use CSS and XPath on purpose: the locator lab compares them with
    // role locators, the feature lab shows each API, the healing specs break selectors to be healed.
    // Mobile specs select native elements through Appium, where there are no role locators.
    files: [
      'packages/playwright-framework/tests/locators/**/*.ts',
      'packages/playwright-framework/tests/features/**/*.ts',
      'packages/playwright-framework/tests/healing/**/*.ts',
      'packages/examples/labs/**/*.ts',
      'packages/mobile-framework/tests/**/*.ts',
    ],
    rules: { 'playwright/no-raw-locators': 'off' },
  },
  {
    // Mobile specs hold WebdriverIO elements, not Playwright locators: there is no web-first
    // assertion to prefer. They poll with expect.poll instead (see packages/mobile-framework).
    files: ['packages/mobile-framework/tests/**/*.ts'],
    rules: { 'playwright/prefer-web-first-assertions': 'off' },
  },
  {
    // BDD steps run inside the tests playwright-bdd generates, so their expects are in a test; and the
    // keyword-driven spec's assertions live in its keywords (styles/login/keywords/keywords.ts).
    files: ['packages/examples/styles/login/bdd/*.steps.ts'],
    rules: { 'playwright/no-standalone-expect': 'off' },
  },
  {
    files: ['packages/examples/styles/login/5-keyword-driven.spec.ts'],
    rules: { 'playwright/expect-expect': 'off' },
  },
  {
    // Setup projects prepare state (health checks, sign-in); they record results, not assertions.
    files: ['packages/*/tests/setup/**/*.ts'],
    rules: { 'playwright/expect-expect': 'off' },
  },
  {
    // The demo Electron app is CommonJS: a sandboxed preload can only require('electron').
    files: ['packages/playwright-framework/demo-apps/electron/**/*.js'],
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
  {
    // React components and the web app: the rules of hooks.
    files: ['packages/dashboard/**/*.tsx', 'apps/web/**/*.tsx'],
    plugins: { 'react-hooks': reactHooks },
    rules: reactHooks.configs.recommended.rules,
  },
);
