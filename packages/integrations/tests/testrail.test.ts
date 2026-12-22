// Unit tests for the TestRail adapter, reading and publishing against recorded answers.
import { ConfigError, parseEnv } from '@aiqa/shared';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  IntegrationHttpError,
  TestRailAdapter,
  allowedHosts,
  checkedTestManagement,
  elapsed,
  formatDryRun,
  integrationSettings,
  loadRecordings,
  startReplay,
  type ReplayServer,
  type TestRailOptions,
} from '../src';

const RECORDINGS = path.join(__dirname, '..', 'recordings', 'testrail');
let server: ReplayServer | undefined;

afterEach(async () => {
  await server?.close();
  server = undefined;
});

async function testrail(options: Partial<TestRailOptions> = {}) {
  server = await startReplay(loadRecordings(RECORDINGS));
  const settings = integrationSettings(
    parseEnv({
      TESTRAIL_URL: server.url,
      TESTRAIL_USER: 'tester@example.com',
      TESTRAIL_API_KEY: 'fake-testrail-key',
    }),
  );
  return new TestRailAdapter(settings.testrail!, { allowedHosts: allowedHosts(settings), ...options });
}

const run = {
  name: 'Regression on Chrome',
  results: [
    { caseId: 'C1', status: 'passed' as const, comment: 'Add an item to the cart', durationMs: 4200 },
    { caseId: 'C2', status: 'failed' as const, comment: 'expected 1, received 0', durationMs: 65_000 },
    { caseId: 'C3', status: 'skipped' as const },
  ],
};

describe('elapsed', () => {
  it('writes time the way TestRail reads it, never under a second', () => {
    expect(elapsed(0)).toBe('1s');
    expect(elapsed(65_000)).toBe('1m 5s');
    expect(elapsed(3_600_000)).toBe('1h');
  });
});

describe('TestRailAdapter reads', () => {
  it('reads a case with separated steps', async () => {
    const found = await checkedTestManagement(await testrail()).readTestCase('C1');
    expect(found).toEqual({
      id: 'C1',
      title: 'Add an item to the cart',
      preconditions: ['Signed in as standard_user', 'The cart is empty'],
      steps: [
        { action: 'Open the inventory page', expected: 'Six products are listed' },
        {
          action: 'Add the backpack to the cart',
          data: 'Sauce Labs Backpack',
          expected: 'The cart badge shows 1',
        },
      ],
      url: `${server!.url}/index.php?/cases/view/1`,
    });
    expect(server!.received[0]?.headers.authorization).toMatch(/^Basic /);
  });

  it('reads a case written as text, with the expected result on the last step', async () => {
    const found = await (await testrail()).readTestCase('2');
    expect(found.steps).toEqual([
      { action: 'Add the backpack to the cart' },
      { action: 'Open the cart' },
      { action: 'Remove the backpack', expected: 'The cart badge is hidden' },
    ]);
  });

  it('says what TestRail answered for a case that does not exist', async () => {
    const adapter = await testrail();
    await expect(adapter.readTestCase('C404')).rejects.toThrow(IntegrationHttpError);
    await expect(adapter.readTestCase('SHOP-1')).rejects.toThrow(ConfigError);
  });
});

describe('TestRailAdapter publishes', () => {
  it('shows the results as a dry run, without skipped ones, and sends nothing', async () => {
    const outcome = await (await testrail({ runId: 12 })).publishResults(run);
    expect(outcome.sent).toBe(false);
    if (outcome.sent) return;
    expect(outcome.request.url).toBe(`${server!.url}/index.php?/api/v2/add_results_for_cases/12`);
    expect(outcome.request.body).toEqual({
      results: [
        { case_id: 1, status_id: 1, comment: 'Add an item to the cart', elapsed: '4s' },
        { case_id: 2, status_id: 5, comment: 'expected 1, received 0', elapsed: '1m 5s' },
      ],
    });
    expect(formatDryRun(outcome.request)).not.toContain('fake-testrail-key');
    expect(server!.received).toHaveLength(0);
  });

  it('adds the results to the run with --send', async () => {
    const outcome = await (await testrail({ runId: 12, send: true })).publishResults(run);
    expect(outcome).toEqual({
      sent: true,
      status: 200,
      data: { count: 2, target: 'R12', url: `${server!.url}/index.php?/runs/view/12` },
    });
    expect(server!.unmatched).toHaveLength(0);
  });

  it('needs a run, and something other than skipped results', async () => {
    await expect((await testrail()).publishResults(run)).rejects.toThrow(/--run/);
    await server?.close();
    const onlySkipped = { name: 'run', results: [{ caseId: 'C3', status: 'skipped' as const }] };
    await expect((await testrail({ runId: 12 })).publishResults(onlySkipped)).rejects.toThrow(/skipped/);
  });
});
