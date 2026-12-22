// Unit tests for run notifications: the message, and sending it to Slack, Teams and e-mail.
import { ConfigError, parseEnv } from '@aiqa/shared';
import nodemailer from 'nodemailer';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  IntegrationHttpError,
  allowedHosts,
  emailSettings,
  isAddress,
  formatNotification,
  integrationSettings,
  loadRecordings,
  notify,
  notifyByEmail,
  notifyEmail,
  notifySlack,
  notifyRunSchema,
  slackMessage,
  teamsMessage,
  topFailures,
  type NotifyRun,
  type ReplayServer,
  startReplay,
} from '../src';

const RECORDINGS = path.join(__dirname, '..', 'recordings');
const SLACK_PATH = '/services/T00000000/B00000000/XXXXXXXXXXXXXXXXXXXXXXXX';
let server: ReplayServer | undefined;

afterEach(async () => {
  await server?.close();
  server = undefined;
});

const run = (over: Partial<NotifyRun> = {}): NotifyRun =>
  notifyRunSchema.parse({
    suite: 'ui',
    pipeline: 'GitHub Actions',
    branch: 'main',
    sha: 'abc1234def5678',
    reportUrl: 'https://example.test/runs/42',
    startedAt: '2026-12-18T10:00:00.000Z',
    durationMs: 252_000,
    total: 120,
    passed: 112,
    failed: 7,
    flaky: 1,
    skipped: 0,
    failures: [
      { title: 'checkout keeps the total', file: 'checkout.spec.ts', error: 'expected 29.99' },
      { title: 'cart badge <b> & count', file: 'cart.spec.ts', error: 'expected 1', isNew: true },
      ...['a', 'b', 'c', 'd', 'e'].map((t) => ({ title: `old failure ${t}` })),
    ],
    changes: { newlyFailing: ['cart badge <b> & count'], fixed: ['login shows an error'] },
    ...over,
  });

describe('the message', () => {
  it('shows what ran, the top five failures with new ones first, and what changed', () => {
    const text = formatNotification(run());
    expect(text.split('\n')[0]).toBe('ui failed on main: 7 of 120 tests failed');
    expect(text).toContain('120 tests: 112 passed, 7 failed, 1 flaky, in 4m 12s (GitHub Actions, abc1234)');
    expect(topFailures(run()).map((f) => f.title)[0]).toBe('cart badge <b> & count');
    expect(topFailures(run())).toHaveLength(5);
    expect(text).toContain('and 2 more failures');
    expect(text).toContain('Since the last run: 1 newly failing, 1 fixed.');
    expect(text).toContain('Report: https://example.test/runs/42');
  });

  it('says a green run passed, and a first run has nothing to compare with', () => {
    const text = formatNotification(run({ failed: 0, passed: 119, failures: [], changes: undefined }));
    expect(text).toMatch(/^ui passed on main: 120 tests/);
    expect(text).not.toContain('Failures:');
    expect(text).toContain('First recorded run of this suite.');
  });
});

describe('Slack', () => {
  it('builds Block Kit with escaped text, links to the report and a plain fallback', () => {
    const message = slackMessage(run());
    expect(message.text).toBe('ui failed on main: 7 of 120 tests failed');
    const json = JSON.stringify(message.blocks);
    expect(json).toContain('cart badge &lt;b&gt; &amp; count');
    expect(json).toContain('<https://example.test/runs/42|checkout keeps the total>');
    expect(json).toContain('Open the report');
  });

  it('posts to the webhook and reads Slack\'s "ok"', async () => {
    server = await startReplay(loadRecordings(path.join(RECORDINGS, 'slack')));
    const settings = integrationSettings(parseEnv({ SLACK_WEBHOOK_URL: `${server.url}${SLACK_PATH}` }));
    const outcome = await notifySlack(settings.slack!, run(), {
      allowedHosts: allowedHosts(settings),
      send: true,
    });
    expect(outcome).toEqual({ sent: true, status: 200, data: 'ok' });
    expect(server.received[0]?.recording).toBe('post a run message');
  });

  it('is a dry run unless sent, with the webhook path masked', async () => {
    const settings = integrationSettings(
      parseEnv({ SLACK_WEBHOOK_URL: `https://hooks.slack.com${SLACK_PATH}` }),
    );
    const outcome = await notifySlack(settings.slack!, run(), { allowedHosts: allowedHosts(settings) });
    expect(outcome.sent).toBe(false);
    if (!outcome.sent) expect(outcome.request.url).toBe('https://hooks.slack.com***');
  });

  it("raises Slack's reason when it refuses the message", async () => {
    server = await startReplay(loadRecordings(path.join(RECORDINGS, 'slack')));
    const settings = integrationSettings(
      parseEnv({ SLACK_WEBHOOK_URL: `${server.url}/services/T00000000/B00000000/REMOVED0000000000000000` }),
    );
    const sent = notifySlack(settings.slack!, run(), { allowedHosts: allowedHosts(settings), send: true });
    await expect(sent).rejects.toThrow(IntegrationHttpError);
    await expect(sent).rejects.toThrow(/no_service/);
    await expect(sent).rejects.not.toThrow(/REMOVED/);
  });
});

describe('Teams', () => {
  it('wraps one Adaptive Card in a message', () => {
    const message = teamsMessage(run()) as {
      attachments: { contentType: string; content: { body: unknown[] } }[];
    };
    expect(message.attachments[0]?.contentType).toBe('application/vnd.microsoft.card.adaptive');
    const card = JSON.stringify(message.attachments[0]?.content);
    expect(card).toContain('"color":"Attention"');
    expect(card).toContain('Action.OpenUrl');
    expect(card).toContain('**New:** cart badge <b> & count');
  });

  it.each([
    [
      'a Workflows webhook',
      '/workflows/abc123/triggers/manual/paths/invoke?api-version=2016-06-01&sig=fakesig',
      202,
    ],
    ['a connector webhook', '/webhookb2/fake@fake/IncomingWebhook/fake/fake', 200],
  ])('posts to %s', async (_name, webhook, status) => {
    server = await startReplay(loadRecordings(path.join(RECORDINGS, 'teams')));
    const results = await notify(run(), {
      env: parseEnv({ TEAMS_WEBHOOK_URL: `${server.url}${webhook}` }),
      channels: ['teams'],
      send: true,
    });
    expect(results).toEqual([{ channel: 'teams', status: 'sent', detail: `teams answered ${status}` }]);
    expect(server.unmatched).toEqual([]);
  });
});

describe('e-mail', () => {
  it('is off until NOTIFY_EMAIL_TO is set, and uses Mailpit by default', () => {
    expect(emailSettings(parseEnv({}))).toBeUndefined();
    const settings = emailSettings(parseEnv({ NOTIFY_EMAIL_TO: 'qa@example.test, lead@example.test' }));
    expect(settings?.smtpUrl.toString()).toBe('smtp://localhost:1025');
    expect(settings?.to).toEqual(['qa@example.test', 'lead@example.test']);
  });

  it('refuses an address that is not one', () => {
    expect(() => emailSettings(parseEnv({ NOTIFY_EMAIL_TO: 'qa@example.test, nobody' }))).toThrow(
      ConfigError,
    );
  });

  it('checks addresses in time linear in their length, whatever they hold', () => {
    for (const ok of ['qa@example.test', 'a.b+c@mail.example.co.uk']) expect(isAddress(ok)).toBe(true);
    for (const bad of [
      'nobody',
      '@example.test',
      'qa@example',
      'qa@.test',
      'qa@test.',
      'a@b@c.d',
      'q a@x.y',
      '<q@x.y>',
    ])
      expect(isAddress(bad)).toBe(false);
    const started = Date.now();
    expect(isAddress(`!@!.${'!.'.repeat(50_000)}`)).toBe(false); // ends in a dot
    expect(Date.now() - started).toBeLessThan(100);
  });

  it('builds the same message as text and as escaped HTML', () => {
    const email = notifyEmail(run(), { from: 'AI-QA <no-reply@aiqa.test>', to: ['qa@example.test'] });
    expect(email.subject).toBe('[aiqa] ui failed on main: 7 of 120 tests failed');
    expect(email.text).toBe(formatNotification(run()));
    expect(email.html).toContain('cart badge &lt;b&gt; &amp; count');
    expect(email.html).toContain('<a href="https://example.test/runs/42">Open the report</a>');
  });

  it('masks the SMTP password in a dry run, and sends through the transport', async () => {
    const settings = emailSettings(
      parseEnv({
        NOTIFY_EMAIL_TO: 'qa@example.test',
        SMTP_URL: 'smtps://ci:fake-smtp-pass@smtp.example.test:465',
      }),
    )!;
    const dry = await notifyByEmail(settings, run());
    expect(dry).toMatchObject({ sent: false, server: 'smtps://ci:***@smtp.example.test:465' });
    const transport = nodemailer.createTransport({ jsonTransport: true });
    const sent = await notifyByEmail(settings, run(), { send: true, transport });
    expect(sent.sent).toBe(true);
  });
});

describe('notify', () => {
  it('skips channels that are not configured, so a fork sends nothing', async () => {
    const results = await notify(run(), { env: parseEnv({}), send: true });
    expect(results.map((r) => r.status)).toEqual(['not-configured', 'not-configured', 'not-configured']);
  });

  it('skips a green run when only failures are wanted', async () => {
    const results = await notify(run({ failed: 0, failures: [] }), {
      env: parseEnv({ SLACK_WEBHOOK_URL: `https://hooks.slack.com${SLACK_PATH}` }),
      channels: ['slack'],
      onlyFailures: true,
    });
    expect(results[0]?.status).toBe('skipped');
  });

  it('prints every configured channel as a dry run unless sent', async () => {
    const results = await notify(run(), {
      env: parseEnv({
        SLACK_WEBHOOK_URL: `https://hooks.slack.com${SLACK_PATH}`,
        NOTIFY_EMAIL_TO: 'qa@example.test',
      }),
    });
    expect(results.map((r) => [r.channel, r.status])).toEqual([
      ['slack', 'dry-run'],
      ['teams', 'not-configured'],
      ['email', 'dry-run'],
    ]);
    const preview = results.map((r) => ('preview' in r ? r.preview : '')).join('\n');
    expect(preview).toContain('Dry run, nothing sent to slack');
    expect(preview).toContain('Subject: [aiqa] ui failed on main');
    expect(preview).not.toContain('XXXXXXXX');
  });
});
