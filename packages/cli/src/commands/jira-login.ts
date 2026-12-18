// `aiqa jira login` and `logout` (Phase 12, I2): the Jira API token lives in the OS secret store
// (Windows Credential Manager, macOS Keychain, libsecret on Linux), never in a file. Every command
// that reads Jira picks it up when .env has JIRA_BASE_URL and JIRA_EMAIL but no JIRA_API_TOKEN.
//
// The store is reached through @napi-rs/keyring, loaded only when a Jira token is needed, so the
// other commands never load the native module.
import { allowedHosts, integrationSettings, IntegrationHttpError, JiraTracker } from '@aiqa/integrations';
import { ConfigError, type Env } from '@aiqa/shared';

/** The entry's service name in the secret store; the account is the site and the email. */
export const SECRET_SERVICE = 'aiqa-jira';

/** The little of a secret store the commands use. Tests pass an in-memory one. */
export interface SecretStore {
  get(service: string, account: string): Promise<string | null>;
  set(service: string, account: string, secret: string): Promise<void>;
  /** True when there was an entry to remove. */
  remove(service: string, account: string): Promise<boolean>;
}

/** The OS secret store, through @napi-rs/keyring. */
export const osSecretStore: SecretStore = {
  async get(service, account) {
    const { Entry } = await import('@napi-rs/keyring');
    return new Entry(service, account).getPassword();
  },
  async set(service, account, secret) {
    const { Entry } = await import('@napi-rs/keyring');
    new Entry(service, account).setPassword(secret);
  },
  async remove(service, account) {
    const { Entry } = await import('@napi-rs/keyring');
    return new Entry(service, account).deletePassword();
  },
};

type JiraVars = Partial<Record<'JIRA_BASE_URL' | 'JIRA_EMAIL' | 'JIRA_API_TOKEN', string>>;

/** The store's account for this site and user: `your-domain.atlassian.net:you@example.com`. */
export function jiraAccount(vars: JiraVars): string {
  if (!vars.JIRA_BASE_URL || !vars.JIRA_EMAIL)
    throw new ConfigError(
      'Set JIRA_BASE_URL and JIRA_EMAIL in .env first; the token itself goes in the secret store.',
    );
  let host: string;
  try {
    host = new URL(vars.JIRA_BASE_URL).host;
  } catch {
    throw new ConfigError(`JIRA_BASE_URL is not a URL: ${vars.JIRA_BASE_URL}`);
  }
  return `${host}:${vars.JIRA_EMAIL.toLowerCase()}`;
}

/**
 * Fills JIRA_API_TOKEN from the secret store when .env sets the site and the email but no token.
 * A token in .env or the shell wins. A store that cannot be read (no secret service on a CI runner)
 * leaves the variables as they are, so the command says what is missing as it did before.
 */
export async function useStoredJiraToken(
  vars: NodeJS.ProcessEnv,
  store: SecretStore = osSecretStore,
): Promise<boolean> {
  if (vars.JIRA_API_TOKEN || !vars.JIRA_BASE_URL || !vars.JIRA_EMAIL) return false;
  let token: string | null;
  try {
    token = await store.get(SECRET_SERVICE, jiraAccount(vars));
  } catch {
    return false;
  }
  if (!token) return false;
  vars.JIRA_API_TOKEN = token;
  return true;
}

export interface LoginDeps {
  store?: SecretStore;
  fetch?: typeof globalThis.fetch;
}

/** Checks the token against the site (`GET /myself`, a read) and keeps it only if Jira accepts it. */
export async function jiraLogin(token: string, env: Env, deps: LoginDeps = {}): Promise<string> {
  const secret = token.trim();
  if (!secret) throw new ConfigError('No token given. Paste the API token from id.atlassian.com.');
  const account = jiraAccount(env);
  const settings = integrationSettings({ ...env, JIRA_API_TOKEN: secret });
  const jira = new JiraTracker(settings.jira!, {
    allowedHosts: allowedHosts(settings),
    ...(deps.fetch ? { fetch: deps.fetch } : {}),
  });
  let me: { displayName: string };
  try {
    me = await jira.whoAmI();
  } catch (error) {
    if (error instanceof IntegrationHttpError && (error.status === 401 || error.status === 403))
      throw new ConfigError(
        `Jira did not accept that token for ${env.JIRA_EMAIL} (it answered ${error.status}); nothing was stored.`,
      );
    throw error;
  }
  try {
    await (deps.store ?? osSecretStore).set(SECRET_SERVICE, account, secret);
  } catch (error) {
    throw new ConfigError(`Could not save the token in your OS secret store: ${(error as Error).message}`);
  }
  const lines = [
    `Signed in to ${account.split(':')[0]} as ${me.displayName}. The token is in your OS secret store.`,
  ];
  if (env.JIRA_API_TOKEN)
    lines.push('JIRA_API_TOKEN is still set in .env or the shell, and it wins: remove it to use this one.');
  return lines.join('\n');
}

/** Removes the stored token for this site and user. */
export async function jiraLogout(env: Env, store: SecretStore = osSecretStore): Promise<string> {
  const account = jiraAccount(env);
  let removed: boolean;
  try {
    removed = await store.remove(SECRET_SERVICE, account);
  } catch (error) {
    throw new ConfigError(`Could not reach your OS secret store: ${(error as Error).message}`);
  }
  return removed
    ? `Removed the Jira token for ${account} from your OS secret store.`
    : `No Jira token was stored for ${account}.`;
}

/** Reads the token: hidden typing in a terminal, or one line piped in (`... | aiqa jira login`). */
export async function readToken(input: NodeJS.ReadStream = process.stdin): Promise<string> {
  if (!input.isTTY) {
    let text = '';
    for await (const chunk of input) text += String(chunk);
    return text.split(/\r?\n/)[0] ?? '';
  }
  process.stdout.write('Jira API token (typing is hidden): ');
  input.setRawMode(true);
  input.resume();
  return new Promise((resolve, reject) => {
    let typed = '';
    const done = (fn: () => void) => {
      input.setRawMode(false);
      input.pause();
      input.removeListener('data', onData);
      process.stdout.write('\n');
      fn();
    };
    const onData = (chunk: Buffer) => {
      for (const ch of chunk.toString('utf8')) {
        if (ch === '\r' || ch === '\n') return done(() => resolve(typed));
        if (ch === '\u0003') return done(() => reject(new Error('Cancelled.')));
        if (ch === '\u007f' || ch === '\b') typed = typed.slice(0, -1);
        else typed += ch;
      }
    };
    input.on('data', onData);
  });
}
