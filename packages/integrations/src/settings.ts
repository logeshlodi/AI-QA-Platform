import { ConfigError, loadEnv, type Env } from '@aiqa/shared';

/**
 * Which integrations are configured, read from the environment (`shared/env.ts`). An integration is
 * on only when all of its variables are set; half a configuration is an error that names what is
 * missing, so a typo does not quietly turn an integration off.
 */
export const INTEGRATIONS = ['jira', 'azure-boards', 'slack', 'teams'] as const;
export type IntegrationName = (typeof INTEGRATIONS)[number];

export interface ServiceSettings {
  name: IntegrationName;
  /** Where every request for this service goes; its host is the only one the service may reach. */
  baseUrl: URL;
  /** Headers every request carries (the credentials). Masked whenever a request is printed. */
  headers: Record<string, string>;
  /** Strings that must never be printed: tokens, and a webhook's secret path. */
  secrets: string[];
}

export type IntegrationEnv = Pick<
  Env,
  | 'JIRA_BASE_URL'
  | 'JIRA_EMAIL'
  | 'JIRA_API_TOKEN'
  | 'AZURE_BOARDS_URL'
  | 'AZURE_BOARDS_TOKEN'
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
  if (missing.length)
    throw new ConfigError(
      `${name}: set ${missing.join(' and ')} as well, or unset the others to turn it off.`,
    );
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

/** The hosts (with port) the configured integrations may reach; any other host is refused. */
export function allowedHosts(settings: Partial<Record<IntegrationName, ServiceSettings>>): string[] {
  return [...new Set(Object.values(settings).map((s) => s.baseUrl.host))];
}
