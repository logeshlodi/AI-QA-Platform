// Unit tests for aiqa notify: comparing a suite's latest run with the one before, against a
// recorded Slack.
import { ConfigError, parseEnv } from '@aiqa/shared';
import { loadRecordings, startReplay, type ReplayServer } from '@aiqa/integrations';
import type { ResultRecord, StoredRun } from '@aiqa/reporting-engine';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  buildNotifyRun,
  ciRunUrl,
  firstLine,
  notifyEnv,
  parseChannels,
  runNotify,
} from '../src/commands/notify';

const RECORDINGS = path.resolve(__dirname, '..', '..', 'integrations', 'recordings', 'slack');
let server: ReplayServer | undefined;

afterEach(async () => {
  await server?.close();
  server = undefined;
});

const result = (runId: string, testId: string, status: ResultRecord['status'], retry = 0): ResultRecord => ({
  runId,
  testId,
  retry,
  title: `test ${testId}`,
  file: `${testId}.spec.ts`,
  project: 'chromium',
  status,
  durationMs: 1000,
  ...(status === 'failed' ? { errorMessage: '\u001b[31mexpected 1\u001b[39m\n\nreceived 0' } : {}),
});

const stored = (
  id: string,
  suite: string,
  at: string,
  results: [string, ResultRecord['status']][],
): StoredRun => ({
  run: {
    id,
    suite,
    startedAt: `2026-12-${at}T10:00:00.000Z`,
    finishedAt: `2026-12-${at}T10:04:00.000Z`,
    environment: 'ci',
    gitSha: 'abc1234def',
    branch: 'main',
    pipeline: 'GitHub Actions',
  },
  results: results.map(([test, status]) => result(id, test, status)),
});

const history = [
  stored('r1', 'ui', '10', [
    ['a', 'passed'],
    ['b', 'failed'],
    ['c', 'passed'],
  ]),
  stored('r2', 'api', '11', [['x', 'failed']]),
  stored('r3', 'ui', '12', [
    ['a', 'failed'],
    ['b', 'passed'],
    ['c', 'passed'],
  ]),
];

describe('buildNotifyRun', () => {
  it('compares the latest run of a suite with the one before it', () => {
    const run = buildNotifyRun(history, { suite: 'ui' })!;
    expect(run).toMatchObject({ suite: 'ui', total: 3, passed: 2, failed: 1, durationMs: 240_000 });
    expect(run.failures).toEqual([
      { title: 'test a [chromium]', file: 'a.spec.ts', error: 'expected 1', isNew: true },
    ]);
    expect(run.changes).toEqual({ newlyFailing: ['test a'], fixed: ['test b'] });
  });

  it('takes the latest run of any suite, and a first run has no changes', () => {
    const run = buildNotifyRun(history)!;
    expect(run.suite).toBe('ui');
    expect(buildNotifyRun(history, { suite: 'api' })?.changes).toBeUndefined();
    expect(buildNotifyRun(history, { suite: 'mobile' })).toBeUndefined();
  });
});

describe('helpers', () => {
  it('keeps the first line of an error without colour codes', () => {
    expect(firstLine('\u001b[2m\n  expect(page).toHaveTitle\u001b[22m\nmore')).toBe(
      'expect(page).toHaveTitle',
    );
  });

  it('finds the CI run page on each CI system', () => {
    expect(
      ciRunUrl({ GITHUB_SERVER_URL: 'https://github.com', GITHUB_REPOSITORY: 'o/r', GITHUB_RUN_ID: '7' }),
    ).toBe('https://github.com/o/r/actions/runs/7');
    expect(ciRunUrl({ BUILD_URL: 'https://jenkins.example.test/job/x/3/' })).toBe(
      'https://jenkins.example.test/job/x/3/',
    );
    expect(
      ciRunUrl({
        SYSTEM_COLLECTIONURI: 'https://dev.azure.com/org/',
        SYSTEM_TEAMPROJECT: 'My App',
        BUILD_BUILDID: '9',
      }),
    ).toBe('https://dev.azure.com/org/My%20App/_build/results?buildId=9');
    expect(ciRunUrl({})).toBeUndefined();
  });

  it('refuses a channel it does not know', () => {
    expect(parseChannels('slack, Teams')).toEqual(['slack', 'teams']);
    expect(() => parseChannels('slack,pager')).toThrow(ConfigError);
  });
});

describe('runNotify', () => {
  it('says what is not configured and sends nothing', async () => {
    const out = await runNotify({ suite: 'ui' }, history, parseEnv({}));
    expect(out).toContain('slack: not configured, nothing sent (set SLACK_WEBHOOK_URL to turn it on).');
    expect(out).toContain('email: not configured');
  });

  it('says when there is no run to send', async () => {
    expect(await runNotify({}, [], parseEnv({}))).toMatch(/^No runs recorded/);
  });

  it('sends to Slack with --send', async () => {
    server = await startReplay(loadRecordings(RECORDINGS));
    const env = parseEnv({
      SLACK_WEBHOOK_URL: `${server.url}/services/T00000000/B00000000/XXXXXXXXXXXXXXXXXXXXXXXX`,
    });
    const out = await runNotify(
      { suite: 'ui', to: 'slack', send: true, reportUrl: 'https://example.test/r/3' },
      history,
      env,
    );
    expect(out).toBe('slack: sent, slack answered 200.');
    expect(server.received[0]?.body).toContain('test a [chromium]');
  });
});

describe('in CI', () => {
  it('reads an empty secret or an unexpanded Azure variable as not set', () => {
    const env = notifyEnv({
      SLACK_WEBHOOK_URL: '',
      TEAMS_WEBHOOK_URL: '$(TEAMS_WEBHOOK_URL)',
      MAIL_FROM: 'a@b.c',
      CI: '',
    });
    expect(env).toEqual({ MAIL_FROM: 'a@b.c', CI: '' });
    expect(() => parseEnv(env)).not.toThrow();
  });

  it('sends only the runs this build made, one message per suite', async () => {
    const out = await runNotify({ suite: 'ui,api', since: '2026-12-12T00:00:00Z' }, history, parseEnv({}));
    expect(out).toContain('ui:\nslack: not configured');
    expect(out).toContain('api: no recorded run in this build, so nothing to say.');
    expect(
      await runNotify(
        { suite: 'ui', since: String(Date.parse('2026-12-13T00:00:00Z')) },
        history,
        parseEnv({}),
      ),
    ).toBe('ui: no recorded run in this build, so nothing to say.');
    await expect(runNotify({ since: 'yesterday' }, history, parseEnv({}))).rejects.toThrow(ConfigError);
  });
});
