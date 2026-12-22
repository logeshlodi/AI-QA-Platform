// Unit tests for the replay server that answers integration calls from recorded requests.
import { parseEnv } from '@aiqa/shared';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  IntegrationClient,
  IntegrationHttpError,
  allowedHosts,
  integrationSettings,
  loadRecordings,
  startReplay,
  type ReplayServer,
} from '../src';

const FIXTURES = path.join(__dirname, 'fixtures', 'recordings', 'example');
let server: ReplayServer | undefined;

afterEach(async () => {
  await server?.close();
  server = undefined;
});

function clientFor(url: string, send: boolean) {
  const settings = integrationSettings(
    parseEnv({ JIRA_BASE_URL: url, JIRA_EMAIL: 'tester@example.com', JIRA_API_TOKEN: 'fake-jira-token' }),
  );
  return new IntegrationClient(settings.jira!, { allowedHosts: allowedHosts(settings), send });
}

describe('loadRecordings', () => {
  it('reads every file in a folder and its subfolders, one recording or a list per file', () => {
    expect(loadRecordings(FIXTURES).map((r) => r.name)).toEqual([
      'read an issue',
      'create an issue',
      'add a comment',
    ]);
  });
});

describe('startReplay', () => {
  it('answers an adapter with the recording that matches, and keeps what it received', async () => {
    server = await startReplay(loadRecordings(FIXTURES));
    const client = clientFor(server.url, true);

    const read = await client.request(
      { method: 'GET', path: '/api/issues/SHOP-12' },
      z.object({ key: z.string(), status: z.string() }),
    );
    expect(read).toEqual({ sent: true, status: 200, data: { key: 'SHOP-12', status: 'In Progress' } });

    const created = await client.request(
      { method: 'POST', path: '/api/issues', body: { title: 'Cart badge stays at 0', severity: 'major' } },
      z.object({ key: z.string() }),
    );
    expect(created).toMatchObject({ sent: true, status: 201, data: { key: 'SHOP-13' } });

    expect(server.received.map((r) => r.recording)).toEqual(['read an issue', 'create an issue']);
    expect(server.received[0]?.headers.authorization).toMatch(/^Basic /);
    expect(server.unmatched).toEqual([]);
  });

  it('answers 501 to a request no recording matches, and lists it', async () => {
    server = await startReplay(loadRecordings(FIXTURES));
    const client = clientFor(server.url, true);
    await expect(
      client.request({ method: 'POST', path: '/api/issues', body: { severity: 'minor' } }, z.unknown()),
    ).rejects.toThrow(IntegrationHttpError);
    expect(server.unmatched.map((r) => `${r.method} ${r.path}`)).toEqual(['POST /api/issues']);
  });

  it('accepts an empty answer when the recording has no body', async () => {
    server = await startReplay(loadRecordings(FIXTURES));
    const client = clientFor(server.url, true);
    const outcome = await client.request(
      { method: 'POST', path: '/api/issues/SHOP-12/comments', body: { text: 'Seen again on the nightly' } },
      z.undefined(),
    );
    expect(outcome).toEqual({ sent: true, status: 201, data: undefined });
  });

  it('receives nothing from a dry run', async () => {
    server = await startReplay(loadRecordings(FIXTURES));
    const outcome = await clientFor(server.url, false).request(
      { method: 'POST', path: '/api/issues', body: { severity: 'major' } },
      z.unknown(),
    );
    expect(outcome.sent).toBe(false);
    expect(server.received).toEqual([]);
  });
});
