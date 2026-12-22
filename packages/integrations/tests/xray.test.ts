// Unit tests for the Xray adapter, reading and publishing against recorded answers.
import { ConfigError, parseEnv } from '@aiqa/shared';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  IntegrationHttpError,
  XrayAdapter,
  allowedHosts,
  formatDryRun,
  integrationSettings,
  loadRecordings,
  startReplay,
  type ReplayServer,
  type XrayOptions,
} from '../src';

const RECORDINGS = path.join(__dirname, '..', 'recordings', 'xray');
const TOKEN = 'fake-xray-token-eyJhbGciOiJIUzI1NiJ9';
let server: ReplayServer | undefined;

afterEach(async () => {
  await server?.close();
  server = undefined;
});

async function xray(options: Partial<XrayOptions> = {}) {
  server = await startReplay(loadRecordings(RECORDINGS));
  const settings = integrationSettings(
    parseEnv({
      XRAY_URL: server.url,
      XRAY_CLIENT_ID: 'fake-xray-client-id',
      XRAY_CLIENT_SECRET: 'fake-xray-secret',
    }),
  );
  return new XrayAdapter(settings.xray!, { allowedHosts: allowedHosts(settings), ...options });
}

const run = {
  name: 'Regression on Chrome',
  results: [
    { caseId: 'SHOP-30', status: 'passed' as const, comment: 'adds an item' },
    { caseId: 'SHOP-31', status: 'blocked' as const },
    { caseId: 'SHOP-32', status: 'skipped' as const },
  ],
};

describe('XrayAdapter reads', () => {
  it('signs in once, then reads a test and its steps with the token', async () => {
    const adapter = await xray();
    const found = await adapter.readTestCase('SHOP-30');
    expect(found).toEqual({
      id: 'SHOP-30',
      title: 'Add an item to the cart',
      preconditions: ['Signed in as standard_user'],
      steps: [
        { action: 'Open the inventory page', expected: 'Six products are listed' },
        {
          action: 'Add the backpack to the cart',
          data: 'Sauce Labs Backpack',
          expected: 'The cart badge shows 1',
        },
      ],
    });
    await expect(adapter.readTestCase('SHOP-404')).rejects.toThrow(IntegrationHttpError);
    const paths = server!.received.map((r) => r.path);
    expect(paths).toEqual(['/api/v2/authenticate', '/api/v2/graphql', '/api/v2/graphql']);
    expect(server!.received[1]?.headers.authorization).toBe(`Bearer ${TOKEN}`);
  });

  it('refuses something that is not a test key', async () => {
    await expect((await xray()).readTestCase('C12')).rejects.toThrow(ConfigError);
  });
});

describe('XrayAdapter publishes', () => {
  it('shows the import as a dry run without signing in', async () => {
    const outcome = await (await xray({ projectKey: 'SHOP', testPlanKey: 'SHOP-50' })).publishResults(run);
    expect(outcome.sent).toBe(false);
    if (outcome.sent) return;
    expect(outcome.request.body).toEqual({
      info: { summary: 'Regression on Chrome', project: 'SHOP', testPlanKey: 'SHOP-50' },
      tests: [
        { testKey: 'SHOP-30', status: 'PASSED', comment: 'adds an item' },
        { testKey: 'SHOP-31', status: 'ABORTED', comment: '' },
        { testKey: 'SHOP-32', status: 'TODO', comment: '' },
      ],
    });
    expect(formatDryRun(outcome.request)).not.toContain('fake-xray-secret');
    expect(server!.received).toHaveLength(0);
  });

  it('imports into the named execution with --send, and never prints the token', async () => {
    const adapter = await xray({ testExecutionKey: 'SHOP-40', send: true, statuses: { blocked: 'BLOCKED' } });
    const outcome = await adapter.publishResults(run);
    expect(outcome).toEqual({
      sent: true,
      status: 200,
      data: { count: 3, target: 'SHOP-40', url: 'https://your-domain.atlassian.net/browse/SHOP-40' },
    });
    const sent = server!.received.at(-1)!;
    expect(sent.body).toContain('"testExecutionKey":"SHOP-40"');
    expect(sent.body).toContain('"status":"BLOCKED"');
  });

  it('needs an execution or a project', async () => {
    await expect((await xray()).publishResults(run)).rejects.toThrow(/--execution/);
  });

  it('says so when the sign-in is refused, without the secret', async () => {
    server = await startReplay([
      {
        name: 'refused',
        request: { method: 'POST', path: '/api/v2/authenticate' },
        response: { status: 401, body: { error: 'fake-xray-secret is not a valid key' } },
      },
    ]);
    const settings = integrationSettings(
      parseEnv({
        XRAY_URL: server.url,
        XRAY_CLIENT_ID: 'fake-xray-client-id',
        XRAY_CLIENT_SECRET: 'fake-xray-secret',
      }),
    );
    const adapter = new XrayAdapter(settings.xray!, {
      allowedHosts: allowedHosts(settings),
      projectKey: 'SHOP',
      send: true,
    });
    const failed = adapter.publishResults(run);
    await expect(failed).rejects.toThrow(IntegrationHttpError);
    await expect(failed).rejects.toThrow(/401/);
    await expect(failed).rejects.not.toThrow(/fake-xray-secret/);
  });
});
