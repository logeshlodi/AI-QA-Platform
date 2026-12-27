// The root Vitest configuration: workspace packages resolved to their source, the unit test files,
// and coverage.
import { defineConfig } from 'vitest/config';
import path from 'node:path';

const pkg = (name: string) => path.resolve(__dirname, 'packages', name, 'src/index.ts');

/**
 * Tests that start a whole program (the CLI, the MCP server, git, Allure) and wait for it. Started beside
 * 250 other files on a busy laptop, one took longer than its 60 seconds and failed the Jenkins build
 * (181 and 184). They run apart from the others, one file at a time, so a time limit measures the program
 * and not the queue for the processor. Add a file here when it starts the CLI or a server.
 */
const STARTS_PROGRAMS = [
  'packages/cli/tests/rag-names.test.ts',
  'packages/cli/tests/automate-approve.test.ts',
  'packages/integrations/tests/knowledge.test.ts',
  'apps/vscode-extension/test/unit/mcp.test.ts',
  'scripts/tests/ai-kit.test.ts',
  'scripts/tests/allure.test.ts',
];

/** Unit tests only. Browser and API specs are run by Playwright. */
const UNIT_TESTS = [
  'packages/{shared,ux,ai-engine,self-healing-engine,reporting-engine,test-data-engine,interview-learning,ai-agents,rag-engine,mcp-server,cli,load-tests,templates,mobile-framework,payments,doc-compare,langgraph-compare,integrations,examples}/tests/**/*.test.ts',
  'apps/order-service/tests/**/*.test.ts',
  // Only the unit tests: the other contract-tests projects need pacts, a mock or the stack.
  'packages/contract-tests/tests/unit/**/*.test.ts',
  // The data framework's own helpers; its specs need the stack and run in Playwright.
  'packages/data-framework/tests/unit/**/*.test.ts',
  'apps/web/tests/**/*.test.ts',
  'apps/vscode-extension/test/unit/**/*.test.ts',
  'apps/documentation/tests/**/*.test.ts',
  'scripts/tests/**/*.test.ts',
];

export default defineConfig({
  resolve: {
    alias: {
      '@aiqa/shared': pkg('shared'),
      '@aiqa/ai-engine': pkg('ai-engine'),
      '@aiqa/self-healing-engine': pkg('self-healing-engine'),
      '@aiqa/reporting-engine': pkg('reporting-engine'),
      '@aiqa/test-data-engine': pkg('test-data-engine'),
      '@aiqa/interview-learning': pkg('interview-learning'),
      '@aiqa/ai-agents': pkg('ai-agents'),
      '@aiqa/templates': pkg('templates'),
      '@aiqa/payments': pkg('payments'),
      '@aiqa/integrations': pkg('integrations'),
      '@aiqa/doc-compare': pkg('doc-compare'),
      // Before the package itself: an alias also matches what follows it after a slash.
      '@aiqa/rag-engine/serve': path.resolve(__dirname, 'packages/rag-engine/src/serve.ts'),
      '@aiqa/rag-engine': pkg('rag-engine'),
    },
  },
  test: {
    environment: 'node',
    projects: [
      { extends: true, test: { name: 'unit', include: UNIT_TESTS, exclude: STARTS_PROGRAMS } },
      {
        extends: true,
        test: {
          name: 'programs',
          include: STARTS_PROGRAMS,
          fileParallelism: false,
          // A group of its own: Vitest finishes one group before it starts the next.
          sequence: { groupOrder: 1 },
        },
      },
    ],
    // `pnpm test:coverage` (CI's quality job). Thresholds start at the figures of 2 Dec 2026 (statements
    // 49 %, branches 47.3 %, functions 51.9 %, lines 48.9 %) rounded down, so coverage can only go up:
    // raise them as tests are added (the ratchet), never lower them. Browser, API and data specs run
    // in Playwright and are not counted here.
    coverage: {
      provider: 'v8',
      include: ['packages/*/src/**/*.{ts,tsx}', 'apps/*/src/**/*.{ts,tsx}', 'scripts/**/*.mjs'],
      exclude: ['**/*.d.ts', '**/index.ts', 'apps/documentation/**', 'scripts/tests/**'],
      reporter: ['text-summary', 'json-summary', 'lcov', 'html'],
      reportsDirectory: 'reports/coverage',
      thresholds: { statements: 48, branches: 46, functions: 51, lines: 48 },
    },
  },
});
