// aiqa results publish: records a run's results in TestRail, Xray or Zephyr, as a dry run unless
// sent.
import { ConfigError, type Env } from '@aiqa/shared';
import {
  TestRailAdapter,
  XrayAdapter,
  ZephyrAdapter,
  allowedHosts,
  checkedTestManagement,
  formatDryRun,
  integrationSettings,
  resultsFromPlaywright,
  type TestManagementAdapter,
  type TestManagementName,
} from '@aiqa/integrations';
import { readFileSync } from 'node:fs';
import path from 'node:path';

export const RESULT_TARGETS = ['testrail', 'xray', 'zephyr'] as const;

export interface PublishFlags {
  to: string;
  /** Playwright's JSON report. */
  report: string;
  name?: string;
  /** TestRail's run (12 or R12). */
  run?: string;
  /** Xray's test execution, or the project and plan for a new one. */
  execution?: string;
  project?: string;
  plan?: string;
  /** Zephyr Scale's test cycle. */
  cycle?: string;
  send?: boolean;
}

const SETUP: Record<TestManagementName, string> = {
  testrail: 'TESTRAIL_URL, TESTRAIL_USER and TESTRAIL_API_KEY',
  xray: 'XRAY_CLIENT_ID and XRAY_CLIENT_SECRET',
  zephyr: 'ZEPHYR_API_TOKEN',
};

function target(to: string): TestManagementName {
  const name = to.toLowerCase();
  if (!(RESULT_TARGETS as readonly string[]).includes(name))
    throw new ConfigError(`--to takes ${RESULT_TARGETS.join(', ')}, not ${to}.`);
  return name as TestManagementName;
}

/** The adapter --to names, made from the .env settings; writes stay dry runs unless --send. */
export function resultsAdapter(
  flags: PublishFlags,
  env: Env,
  fetchImpl?: typeof fetch,
): TestManagementAdapter {
  const name = target(flags.to);
  const settings = integrationSettings(env);
  const service = settings[name];
  if (!service) throw new ConfigError(`${name} is not set up: set ${SETUP[name]} in .env.`);
  const common = {
    allowedHosts: allowedHosts(settings),
    send: flags.send,
    ...(fetchImpl ? { fetch: fetchImpl } : {}),
  };
  if (name === 'testrail') {
    const runId = flags.run ? Number(flags.run.replace(/^R/i, '')) : undefined;
    if (runId !== undefined && !Number.isInteger(runId))
      throw new ConfigError(`--run takes a run id (12), not ${flags.run}.`);
    return checkedTestManagement(new TestRailAdapter(service, { ...common, runId }));
  }
  if (name === 'xray')
    return checkedTestManagement(
      new XrayAdapter(service, {
        ...common,
        testExecutionKey: flags.execution,
        projectKey: flags.project,
        testPlanKey: flags.plan,
      }),
    );
  return checkedTestManagement(
    new ZephyrAdapter(service, { ...common, testCycleKey: flags.cycle, projectKey: flags.project }),
  );
}

/** Reads the report, publishes the results for the cases its tests name, and says what happened. */
export async function publishResults(
  flags: PublishFlags,
  env: Env,
  fetchImpl?: typeof fetch,
): Promise<string> {
  const name = target(flags.to);
  const adapter = resultsAdapter(flags, env, fetchImpl);
  const reportPath = path.resolve(flags.report);
  const results = resultsFromPlaywright(JSON.parse(readFileSync(reportPath, 'utf8')), name);
  if (!results.length)
    throw new ConfigError(
      `No test in ${flags.report} names a ${name} case: put its id in the title, a tag, or an annotation { type: '${name}' }.`,
    );
  const runName = flags.name ?? `Playwright run from ${path.basename(reportPath)}`;
  const outcome = await adapter.publishResults({ name: runName, results });
  if (!outcome.sent) return formatDryRun(outcome.request);
  const { count, target: where, url } = outcome.data;
  const recorded = `Recorded ${count} ${count === 1 ? 'result' : 'results'} in ${name} ${where}`;
  return url ? `${recorded}: ${url}` : `${recorded}.`;
}
