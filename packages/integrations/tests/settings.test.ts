import { ConfigError, parseEnv } from '@aiqa/shared';
import { describe, expect, it } from 'vitest';
import { allowedHosts, integrationSettings } from '../src';

const jira = {
  JIRA_BASE_URL: 'https://shop.atlassian.net',
  JIRA_EMAIL: 'tester@example.com',
  JIRA_API_TOKEN: 'fake-jira-token',
};

describe('integrationSettings', () => {
  it('turns nothing on by default, so no host can be reached', () => {
    const settings = integrationSettings(parseEnv({}));
    expect(settings).toEqual({});
    expect(allowedHosts(settings)).toEqual([]);
  });

  it('turns Jira on with Basic auth from the e-mail and token, and allows its host only', () => {
    const settings = integrationSettings(parseEnv(jira));
    expect(settings.jira?.headers.authorization).toBe(
      `Basic ${Buffer.from('tester@example.com:fake-jira-token').toString('base64')}`,
    );
    expect(settings.jira?.secrets).toEqual(['fake-jira-token']);
    expect(allowedHosts(settings)).toEqual(['shop.atlassian.net']);
  });

  it('names what is missing when an integration is half set up', () => {
    const half = { JIRA_BASE_URL: jira.JIRA_BASE_URL, JIRA_EMAIL: jira.JIRA_EMAIL };
    expect(() => integrationSettings(parseEnv(half))).toThrow(ConfigError);
    expect(() => integrationSettings(parseEnv(half))).toThrow(/JIRA_API_TOKEN/);
  });

  it('refuses plain http except for the local replay server', () => {
    expect(() =>
      integrationSettings(parseEnv({ ...jira, JIRA_BASE_URL: 'http://shop.atlassian.net' })),
    ).toThrow(/https/);
    const local = integrationSettings(parseEnv({ ...jira, JIRA_BASE_URL: 'http://127.0.0.1:4010' }));
    expect(allowedHosts(local)).toEqual(['127.0.0.1:4010']);
  });

  it('uses an empty user name for an Azure Boards token', () => {
    const settings = integrationSettings(
      parseEnv({ AZURE_BOARDS_URL: 'https://dev.azure.com/org/shop', AZURE_BOARDS_TOKEN: 'fake-pat' }),
    );
    expect(settings['azure-boards']?.headers.authorization).toBe(
      `Basic ${Buffer.from(':fake-pat').toString('base64')}`,
    );
  });

  it('treats a webhook path as a secret', () => {
    const settings = integrationSettings(
      parseEnv({ SLACK_WEBHOOK_URL: 'https://hooks.slack.com/services/T000/B000/fakesecret' }),
    );
    expect(settings.slack?.secrets).toEqual(['/services/T000/B000/fakesecret']);
    expect(allowedHosts(settings)).toEqual(['hooks.slack.com']);
  });
});
