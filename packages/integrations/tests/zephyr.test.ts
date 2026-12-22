// Unit tests for the Zephyr adapter, reading and publishing against recorded answers.
import { ConfigError, parseEnv } from '@aiqa/shared';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  ZephyrAdapter,
  allowedHosts,
  formatDryRun,
  integrationSettings,
  loadRecordings,
  startReplay,
  type ReplayServer,
  type ZephyrOptions,
} from '../src';

const RECORDINGS = path.join(__dirname, '..', 'recordings', 'zephyr');
let server: ReplayServer | undefined;

afterEach(async () => {
  await server?.close();
  server = undefined;
});

async function zephyr(options: Partial<ZephyrOptions> = {}) {
  server = await startReplay(loadRecordings(RECORDINGS));
  const settings = integrationSettings(
    parseEnv({ ZEPHYR_URL: `${server.url}/v2`, ZEPHYR_API_TOKEN: 'fake-zephyr-token' }),
  );
  return new ZephyrAdapter(settings.zephyr!, { allowedHosts: allowedHosts(settings), ...options });
}

const run = {
  name: 'Regression on Chrome',
  results: [
    { caseId: 'SHOP-T1', status: 'passed' as const, comment: 'adds an item', durationMs: 4200 },
    { caseId: 'SHOP-T2', status: 'skipped' as const },
  ],
};

describe('ZephyrAdapter reads', () => {
  it('reads a test case and its steps, as text', async () => {
    const found = await (await zephyr()).readTestCase('SHOP-T1');
    expect(found).toEqual({
      id: 'SHOP-T1',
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
    });
    expect(server!.received[0]?.headers.authorization).toBe('Bearer fake-zephyr-token');
  });

  it('refuses something that is not a test case key', async () => {
    await expect((await zephyr()).readTestCase('SHOP-1')).rejects.toThrow(ConfigError);
  });
});

describe('ZephyrAdapter publishes', () => {
  it('shows one execution per result as a dry run, and sends nothing', async () => {
    const outcome = await (await zephyr({ testCycleKey: 'SHOP-R4' })).publishResults(run);
    expect(outcome.sent).toBe(false);
    if (outcome.sent) return;
    expect(outcome.request.body).toEqual({
      projectKey: 'SHOP',
      testCaseKey: 'SHOP-T1',
      testCycleKey: 'SHOP-R4',
      statusName: 'Pass',
      comment: 'adds an item',
      executionTime: 4200,
    });
    expect(outcome.request.followedBy?.map((r) => (r.body as { statusName: string }).statusName)).toEqual([
      'Not Executed',
    ]);
    expect(formatDryRun(outcome.request)).not.toContain('fake-zephyr-token');
    expect(server!.received).toHaveLength(0);
  });

  it('records every result in the cycle with --send', async () => {
    const outcome = await (await zephyr({ testCycleKey: 'SHOP-R4', send: true })).publishResults(run);
    expect(outcome).toEqual({ sent: true, status: 201, data: { count: 2, target: 'SHOP-R4' } });
    expect(server!.received).toHaveLength(2);
    expect(server!.unmatched).toHaveLength(0);
  });

  it('says how far it got when a later result is refused', async () => {
    server = await startReplay([
      {
        name: 'first result',
        request: { method: 'POST', path: '/v2/testexecutions', bodyIncludes: ['SHOP-T1'] },
        response: { status: 201, body: { id: 1 } },
      },
      {
        name: 'unknown case',
        request: { method: 'POST', path: '/v2/testexecutions' },
        response: { status: 400, body: { message: 'Test case not found' } },
      },
    ]);
    const settings = integrationSettings(
      parseEnv({ ZEPHYR_URL: `${server.url}/v2`, ZEPHYR_API_TOKEN: 'fake-zephyr-token' }),
    );
    const adapter = new ZephyrAdapter(settings.zephyr!, {
      allowedHosts: allowedHosts(settings),
      testCycleKey: 'SHOP-R4',
      send: true,
    });
    await expect(adapter.publishResults(run)).rejects.toThrow(/recorded 1 of 2 results, then: .*400/);
  });

  it('needs a cycle, and a project when the cycle key does not name one', async () => {
    await expect((await zephyr()).publishResults(run)).rejects.toThrow(/--cycle/);
    await server?.close();
    await expect((await zephyr({ testCycleKey: 'cycle-4' })).publishResults(run)).rejects.toThrow(/project/);
  });
});
