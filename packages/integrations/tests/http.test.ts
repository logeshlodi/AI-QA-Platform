// Unit tests for the integration HTTP client and for masking secrets in what it logs.
import { parseEnv } from '@aiqa/shared';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import {
  HostNotAllowedError,
  IntegrationClient,
  IntegrationHttpError,
  MASK,
  allowedHosts,
  formatDryRun,
  integrationSettings,
  maskText,
} from '../src';

const settings = integrationSettings(
  parseEnv({
    JIRA_BASE_URL: 'https://shop.atlassian.net',
    JIRA_EMAIL: 'tester@example.com',
    JIRA_API_TOKEN: 'fake-jira-token',
    SLACK_WEBHOOK_URL: 'https://hooks.slack.com/services/T000/B000/fakesecret',
  }),
);
const hosts = allowedHosts(settings);

const answer = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('IntegrationClient', () => {
  it('refuses a host that no integration is configured for, before anything is sent', async () => {
    const fetch = vi.fn();
    const client = new IntegrationClient(settings.jira!, { allowedHosts: hosts, send: true, fetch });
    await expect(
      client.request({ method: 'GET', path: 'https://attacker.example.com/steal' }, z.unknown()),
    ).rejects.toThrow(HostNotAllowedError);
    expect(() => client.plan({ method: 'POST', path: 'https://attacker.example.com/x' })).toThrow(
      /only configured hosts/,
    );
    expect(fetch).not.toHaveBeenCalled();
  });

  it('refuses a configured host when the allow-list given to the client leaves it out', async () => {
    const client = new IntegrationClient(settings.jira!, { allowedHosts: ['hooks.slack.com'] });
    await expect(client.request({ method: 'GET', path: '/rest/api/3/myself' }, z.unknown())).rejects.toThrow(
      'shop.atlassian.net',
    );
  });

  it('returns a write as a dry run, secrets masked, and sends nothing', async () => {
    const fetch = vi.fn();
    const client = new IntegrationClient(settings.jira!, { allowedHosts: hosts, fetch });
    const outcome = await client.request(
      { method: 'POST', path: '/rest/api/3/issue', body: { note: 'token fake-jira-token leaked' } },
      z.unknown(),
    );
    expect(fetch).not.toHaveBeenCalled();
    expect(outcome).toEqual({
      sent: false,
      request: {
        service: 'jira',
        method: 'POST',
        url: 'https://shop.atlassian.net/rest/api/3/issue',
        headers: { accept: 'application/json', 'content-type': 'application/json', authorization: MASK },
        body: { note: `token ${MASK} leaked` },
      },
    });
    const printed = formatDryRun((outcome as { request: Parameters<typeof formatDryRun>[0] }).request);
    expect(printed).toContain('add --send to send it');
    expect(printed).not.toContain('fake-jira-token');
    expect(printed).not.toContain(Buffer.from('tester@example.com:fake-jira-token').toString('base64'));
  });

  it('masks a webhook secret in the printed URL', () => {
    const client = new IntegrationClient(settings.slack!, { allowedHosts: hosts });
    const planned = client.plan({ method: 'POST', path: '', body: { text: 'Nightly failed' } });
    expect(planned.url).toBe(`https://hooks.slack.com${MASK}`);
  });

  it('always sends a read, with the credentials, and checks the answer', async () => {
    const fetch = vi.fn().mockResolvedValue(answer(200, { key: 'SHOP-12' }));
    const client = new IntegrationClient(settings.jira!, { allowedHosts: hosts, fetch });
    const outcome = await client.request(
      { method: 'GET', path: '/rest/api/3/issue/SHOP-12', query: { fields: 'summary' } },
      z.object({ key: z.string() }),
    );
    expect(outcome).toEqual({ sent: true, status: 200, data: { key: 'SHOP-12' } });
    const [url, init] = fetch.mock.calls[0] as [URL, RequestInit];
    expect(url.toString()).toBe('https://shop.atlassian.net/rest/api/3/issue/SHOP-12?fields=summary');
    expect((init.headers as Record<string, string>).authorization).toMatch(/^Basic /);
    expect(init.redirect).toBe('manual');
  });

  it('sends a write when send is on', async () => {
    const fetch = vi.fn().mockResolvedValue(answer(201, { id: '10001', key: 'SHOP-13' }));
    const client = new IntegrationClient(settings.jira!, { allowedHosts: hosts, send: true, fetch });
    const outcome = await client.request(
      { method: 'POST', path: '/rest/api/3/issue', body: { fields: {} } },
      z.object({ key: z.string() }),
    );
    expect(outcome).toMatchObject({ sent: true, status: 201, data: { key: 'SHOP-13' } });
    expect((fetch.mock.calls[0] as [URL, RequestInit])[1].body).toBe('{"fields":{}}');
  });

  it('names the service and status on an error answer, without the token', async () => {
    const fetch = vi.fn().mockResolvedValue(answer(401, { message: 'bad token fake-jira-token' }));
    const client = new IntegrationClient(settings.jira!, { allowedHosts: hosts, fetch });
    const error = await client
      .request({ method: 'GET', path: '/rest/api/3/myself' }, z.unknown())
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(IntegrationHttpError);
    expect((error as IntegrationHttpError).status).toBe(401);
    expect(String(error)).toMatch(/jira: GET \/rest\/api\/3\/myself answered 401/);
    expect(String(error)).not.toContain('fake-jira-token');
  });

  it('fails with the field when the answer has a shape the adapter does not know', async () => {
    const fetch = vi.fn().mockResolvedValue(answer(200, { id: 5 }));
    const client = new IntegrationClient(settings.jira!, { allowedHosts: hosts, fetch });
    await expect(
      client.request({ method: 'GET', path: '/rest/api/3/issue/SHOP-1' }, z.object({ key: z.string() })),
    ).rejects.toThrow(/shape this adapter does not know:\n {2}key:/);
  });
});

describe('maskText', () => {
  it('hides the longest secret first and ignores strings too short to be secrets', () => {
    expect(maskText('a abc fake-token-long fake-token', ['fake-token', 'fake-token-long', 'abc'])).toBe(
      `a abc ${MASK} ${MASK}`,
    );
  });
});
