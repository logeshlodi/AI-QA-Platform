// Allure 3 configuration for the merged report of every suite (`pnpm report:allure`).
// History lives in one JSON-lines file, reports/allure/history.jsonl unless AIQA_ALLURE_HISTORY names
// another (Azure DevOps cleans its workspace, so it keeps the file outside); CI keeps it between runs.
import { execSync } from 'node:child_process';
import os from 'node:os';

const git = (args) => {
  try {
    return execSync(`git ${args}`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return undefined;
  }
};

/** Which CI system is running this, from the variables each one sets. */
export function ciSystem(env = process.env) {
  if (env.GITHUB_ACTIONS) return 'GitHub Actions';
  if (env.JENKINS_URL) return 'Jenkins';
  if (env.TF_BUILD) return 'Azure DevOps';
  return env.CI ? 'CI' : 'local';
}

/**
 * Failure categories: the same rules as the triage step (packages/ai-engine failure-analysis.ts,
 * classifyByRules), in the same order. scripts/tests/allure.test.ts fails if the two drift apart.
 */
export const CATEGORY_PATTERNS = {
  environment: /net::ERR_|ECONNREFUSED|ECONNRESET|ENOTFOUND|ETIMEDOUT|\b50[234]\b|target-down/i,
  test: /strict mode violation|waiting for (locator|getBy)|locator\.\w+: Timeout|element is not (visible|enabled|attached)/i,
  product: /expect\(.*\)\.(not\.)?to\w+|Expected.*\n?.*Received/i,
};

const failed = ['failed', 'broken'];

export default {
  name: 'AI-QA-Platform: every suite',
  output: 'reports/allure/report',
  historyPath: process.env.AIQA_ALLURE_HISTORY || 'reports/allure/history.jsonl',
  historyLimit: 30,
  plugins: {
    // Suite (UI, API, data, ...), then spec file, then describe block; the project is a label.
    awesome: { options: { groupBy: ['parentSuite', 'suite', 'subSuite'] } },
  },
  categories: {
    rules: [
      // Flaky quarantine (quarantine.json): tagged @quarantine, or run by the quarantine job, which
      // sets ALLURE_LABEL_tag=quarantine. First, so a known flaky test is not counted as a new defect.
      {
        id: 'quarantine',
        name: 'Quarantined: known flaky, not blocking (aiqa quarantine list)',
        matchers: { labels: { tag: /^@?quarantine$/i } },
      },
      { id: 'flaky', name: 'Flaky: passed on a retry', matchers: { flaky: true } },
      {
        id: 'environment',
        name: 'Environment: a site or service was down or unreachable',
        matchers: { statuses: failed, message: CATEGORY_PATTERNS.environment },
      },
      {
        id: 'test',
        name: 'Test defect: a locator or wait no longer matches the page',
        matchers: { statuses: failed, message: CATEGORY_PATTERNS.test },
      },
      {
        id: 'product',
        name: 'Product defect: the application behaved differently',
        matchers: { statuses: failed, message: CATEGORY_PATTERNS.product },
      },
      { id: 'unknown', name: 'Not classified yet: run aiqa agents triage', matchers: { statuses: failed } },
    ],
  },
  variables: {
    'CI system': ciSystem(),
    Branch:
      process.env.GITHUB_REF_NAME ??
      process.env.BRANCH_NAME ??
      process.env.BUILD_SOURCEBRANCHNAME ??
      git('rev-parse --abbrev-ref HEAD') ??
      'unknown',
    Commit: (
      process.env.GITHUB_SHA ??
      process.env.GIT_COMMIT ??
      process.env.BUILD_SOURCEVERSION ??
      git('rev-parse HEAD') ??
      'unknown'
    ).slice(0, 7),
    Build:
      process.env.GITHUB_RUN_NUMBER ?? process.env.BUILD_NUMBER ?? process.env.BUILD_BUILDNUMBER ?? 'local',
    Node: process.version,
    OS: `${os.type()} ${os.release()} (${os.arch()})`,
  },
};
