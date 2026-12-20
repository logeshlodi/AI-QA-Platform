import { ConfigError, loadEnv, type Env } from '@aiqa/shared';

/**
 * Which integrations are configured, read from the environment (`shared/env.ts`). An integration is
 * on only when all of its variables are set; half a configuration is an error that names what is
 * missing, so a typo does not quietly turn an integration off.
 */
export const INTEGRATIONS = [
  'jira',
  'azure-boards',
  'testrail',
  'xray',
  'zephyr',
  'slack',
  'teams',
  'github',
] as const;
export type IntegrationName = (typeof INTEGRATIONS)[number];

export interface ServiceSettings {
  name: IntegrationName;
  /** Where every request for this service goes; its host is the only one the service may reach. */
  baseUrl: URL;
  /** Headers every request carries (the credentials). Masked whenever a request is printed. */
  headers: Record<string, string>;
  /** Strings that must never be printed: tokens, and a webhook's secret path. */
  secrets: string[];
  /** What a service exchanges for a token before its first request (Xray's API key id and secret). */
  signIn?: Record<string, string>;
}

export type IntegrationEnv = Pick<
  Env,
  | 'JIRA_BASE_URL'
  | 'JIRA_EMAIL'
  | 'JIRA_API_TOKEN'
  | 'AZURE_BOARDS_URL'
  | 'AZURE_BOARDS_TOKEN'
  | 'TESTRAIL_URL'
  | 'TESTRAIL_USER'
  | 'TESTRAIL_API_KEY'
  | 'XRAY_CLIENT_ID'
  | 'XRAY_CLIENT_SECRET'
  | 'XRAY_URL'
  | 'ZEPHYR_API_TOKEN'
  | 'ZEPHYR_URL'
  | 'SLACK_WEBHOOK_URL'
  | 'TEAMS_WEBHOOK_URL'
>;

const basic = (user: string, password: string) =>
  `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}`;

/** Only HTTPS leaves the machine; plain HTTP is for the local replay server. */
export function isLocalHost(hostname: string): boolean {
  return ['localhost', '127.0.0.1', '[::1]', '::1'].includes(hostname);
}

function serviceUrl(name: IntegrationName, variable: string, value: string): URL {
  const url = new URL(value);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLocalHost(url.hostname)))
    throw new ConfigError(`${name}: ${variable} must be an https:// URL (http:// only for localhost).`);
  return url;
}

function requireAll(name: IntegrationName, vars: Record<string, string | undefined>): boolean {
  const set = Object.entries(vars).filter(([, v]) => v !== undefined);
  if (set.length === 0) return false;
  const missing = Object.keys(vars).filter((k) => vars[k] === undefined);
  if (missing.length) {
    // `aiqa jira login` keeps the Jira token in the OS secret store instead of .env.
    const login = missing.includes('JIRA_API_TOKEN') ? ' (or run aiqa jira login)' : '';
    throw new ConfigError(
      `${name}: set ${missing.join(' and ')}${login} as well, or unset the others to turn it off.`,
    );
  }
  return true;
}

/** Every configured integration, keyed by name. Nothing is configured by default. */
export function integrationSettings(
  env: IntegrationEnv = loadEnv(),
): Partial<Record<IntegrationName, ServiceSettings>> {
  const out: Partial<Record<IntegrationName, ServiceSettings>> = {};

  const jira = {
    JIRA_BASE_URL: env.JIRA_BASE_URL,
    JIRA_EMAIL: env.JIRA_EMAIL,
    JIRA_API_TOKEN: env.JIRA_API_TOKEN,
  };
  if (requireAll('jira', jira)) {
    out.jira = {
      name: 'jira',
      baseUrl: serviceUrl('jira', 'JIRA_BASE_URL', jira.JIRA_BASE_URL!),
      headers: { authorization: basic(jira.JIRA_EMAIL!, jira.JIRA_API_TOKEN!) },
      secrets: [jira.JIRA_API_TOKEN!],
    };
  }

  const azure = { AZURE_BOARDS_URL: env.AZURE_BOARDS_URL, AZURE_BOARDS_TOKEN: env.AZURE_BOARDS_TOKEN };
  if (requireAll('azure-boards', azure)) {
    out['azure-boards'] = {
      name: 'azure-boards',
      baseUrl: serviceUrl('azure-boards', 'AZURE_BOARDS_URL', azure.AZURE_BOARDS_URL!),
      // A personal access token goes in Basic auth with an empty user name.
      headers: { authorization: basic('', azure.AZURE_BOARDS_TOKEN!) },
      secrets: [azure.AZURE_BOARDS_TOKEN!],
    };
  }

  Object.assign(out, testManagementSettings(env));

  for (const [name, value, variable] of [
    ['slack', env.SLACK_WEBHOOK_URL, 'SLACK_WEBHOOK_URL'],
    ['teams', env.TEAMS_WEBHOOK_URL, 'TEAMS_WEBHOOK_URL'],
  ] as const) {
    if (!value) continue;
    const url = serviceUrl(name, variable, value);
    out[name] = {
      name,
      baseUrl: url,
      headers: {},
      secrets: [url.pathname + url.search].filter((s) => s !== '/'),
    };
  }

  return out;
}

export const XRAY_CLOUD = 'https://xray.cloud.getxray.app';
export const ZEPHYR_CLOUD = 'https://api.zephyrscale.smartbear.com/v2';

function testManagementSettings(env: IntegrationEnv): Partial<Record<IntegrationName, ServiceSettings>> {
  const out: Partial<Record<IntegrationName, ServiceSettings>> = {};
  const testrail = {
    TESTRAIL_URL: env.TESTRAIL_URL,
    TESTRAIL_USER: env.TESTRAIL_USER,
    TESTRAIL_API_KEY: env.TESTRAIL_API_KEY,
  };
  if (requireAll('testrail', testrail)) {
    out.testrail = {
      name: 'testrail',
      baseUrl: serviceUrl('testrail', 'TESTRAIL_URL', testrail.TESTRAIL_URL!),
      headers: { authorization: basic(testrail.TESTRAIL_USER!, testrail.TESTRAIL_API_KEY!) },
      secrets: [testrail.TESTRAIL_API_KEY!],
    };
  }
  // Xray signs in with the id and secret for a token that lasts a day; the adapter asks for it.
  const xray = { XRAY_CLIENT_ID: env.XRAY_CLIENT_ID, XRAY_CLIENT_SECRET: env.XRAY_CLIENT_SECRET };
  if (requireAll('xray', xray)) {
    out.xray = {
      name: 'xray',
      baseUrl: serviceUrl('xray', 'XRAY_URL', env.XRAY_URL ?? XRAY_CLOUD),
      headers: {},
      secrets: [xray.XRAY_CLIENT_SECRET!],
      signIn: { client_id: xray.XRAY_CLIENT_ID!, client_secret: xray.XRAY_CLIENT_SECRET! },
    };
  }
  if (env.ZEPHYR_API_TOKEN) {
    out.zephyr = {
      name: 'zephyr',
      baseUrl: serviceUrl('zephyr', 'ZEPHYR_URL', env.ZEPHYR_URL ?? ZEPHYR_CLOUD),
      headers: { authorization: `Bearer ${env.ZEPHYR_API_TOKEN}` },
      secrets: [env.ZEPHYR_API_TOKEN],
    };
  }
  return out;
}

/** The hosts (with port) the configured integrations may reach; any other host is refused. */
export function allowedHosts(settings: Partial<Record<IntegrationName, ServiceSettings>>): string[] {
  return [...new Set(Object.values(settings).map((s) => s.baseUrl.host))];
}
