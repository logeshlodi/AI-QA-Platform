// Unit tests for aiqa results publish: a dry run, and results recorded with --send, against a
// recorded TestRail.
import { ConfigError, parseEnv } from '@aiqa/shared';
import { loadRecordings, startReplay, type ReplayServer } from '@aiqa/integrations';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { publishResults, resultsAdapter } from '../src/commands/results';

const RECORDINGS = path.resolve(__dirname, '..', '..', 'integrations', 'recordings', 'testrail');
let server: ReplayServer | undefined;
let report = '';
let empty = '';

beforeAll(() => {
  const dir = mkdtempSync(path.join(tmpdir(), 'aiqa-results-'));
  report = path.join(dir, 'results.json');
  empty = path.join(dir, 'empty.json');
  const spec = (title: string, status: string) => ({
    title,
    tags: [],
    tests: [{ status, results: [{ status: status === 'expected' ? 'passed' : 'failed', duration: 1000 }] }],
  });
  writeFileSync(
    report,
    JSON.stringify({
      suites: [
        { title: 'cart', specs: [spec('C1 adds an item', 'expected'), spec('C2 removes it', 'unexpected')] },
      ],
    }),
  );
  writeFileSync(
    empty,
    JSON.stringify({ suites: [{ title: 'cart', specs: [spec('adds an item', 'expected')] }] }),
  );
});

afterEach(async () => {
  await server?.close();
  server = undefined;
});

async function env() {
  server = await startReplay(loadRecordings(RECORDINGS));
  return parseEnv({
    TESTRAIL_URL: server.url,
    TESTRAIL_USER: 'tester@example.com',
    TESTRAIL_API_KEY: 'fake-testrail-key',
  });
}

describe('aiqa results publish', () => {
  it('prints a dry run of the results for the cases the report names', async () => {
    const out = await publishResults({ to: 'testrail', report, run: 'R12' }, await env());
    expect(out).toMatch(/^Dry run, nothing sent to testrail/);
    expect(out).toContain('"case_id": 2');
    expect(out).not.toContain('fake-testrail-key');
    expect(server!.received).toHaveLength(0);
  });

  it('records them with --send and says where', async () => {
    const out = await publishResults({ to: 'testrail', report, run: '12', send: true }, await env());
    expect(out).toBe(`Recorded 2 results in testrail R12: ${server!.url}/index.php?/runs/view/12`);
  });

  it('says what to set up, and what the report is missing', async () => {
    expect(() => resultsAdapter({ to: 'zephyr', report }, parseEnv({}))).toThrow(/ZEPHYR_API_TOKEN/);
    expect(() => resultsAdapter({ to: 'qtest', report }, parseEnv({}))).toThrow(ConfigError);
    await expect(publishResults({ to: 'testrail', report: empty, run: '12' }, await env())).rejects.toThrow(
      /names a testrail case/,
    );
  });
});
