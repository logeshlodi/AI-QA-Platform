// Unit tests for reading each integration's settings from the environment.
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
    expect(() => integrationSettings(parseEnv(half))).toThrow(/aiqa jira login/);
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

  it('turns TestRail on with Basic auth from the user and API key', () => {
    const settings = integrationSettings(
      parseEnv({
        TESTRAIL_URL: 'https://shop.testrail.io',
        TESTRAIL_USER: 'tester@example.com',
        TESTRAIL_API_KEY: 'fake-testrail-key',
      }),
    );
    expect(settings.testrail?.headers.authorization).toBe(
      `Basic ${Buffer.from('tester@example.com:fake-testrail-key').toString('base64')}`,
    );
    expect(settings.testrail?.secrets).toEqual(['fake-testrail-key']);
  });

  it('keeps the Xray key for signing in, and uses Xray Cloud unless told otherwise', () => {
    const settings = integrationSettings(
      parseEnv({ XRAY_CLIENT_ID: 'fake-xray-id', XRAY_CLIENT_SECRET: 'fake-xray-secret' }),
    );
    expect(settings.xray?.headers).toEqual({});
    expect(settings.xray?.signIn).toEqual({ client_id: 'fake-xray-id', client_secret: 'fake-xray-secret' });
    expect(settings.xray?.secrets).toEqual(['fake-xray-secret']);
    expect(allowedHosts(settings)).toEqual(['xray.cloud.getxray.app']);
    expect(() => integrationSettings(parseEnv({ XRAY_CLIENT_ID: 'fake-xray-id' }))).toThrow(
      /XRAY_CLIENT_SECRET/,
    );
  });

  it('turns Zephyr Scale on with a bearer token and its cloud API', () => {
    const settings = integrationSettings(parseEnv({ ZEPHYR_API_TOKEN: 'fake-zephyr-token' }));
    expect(settings.zephyr?.headers.authorization).toBe('Bearer fake-zephyr-token');
    expect(settings.zephyr?.baseUrl.toString()).toBe('https://api.zephyrscale.smartbear.com/v2');
  });
});
