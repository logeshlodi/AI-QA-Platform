// Unit tests for aiqa jira login: the stored account entry, against recorded Jira answers.
import { loadRecordings, startReplay, type ReplayServer } from '@aiqa/integrations';
import { ConfigError, parseEnv } from '@aiqa/shared';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  jiraAccount,
  jiraLogin,
  jiraLogout,
  SECRET_SERVICE,
  useStoredJiraToken,
  type SecretStore,
} from '../src/commands/jira-login';

const RECORDINGS = path.join(__dirname, '..', '..', 'integrations', 'recordings', 'jira');
let server: ReplayServer | undefined;

afterEach(async () => {
  await server?.close();
  server = undefined;
});

/** An in-memory stand-in for the OS secret store; CI never touches the real one. */
function memoryStore(): SecretStore & { entries: Map<string, string> } {
  const entries = new Map<string, string>();
  const key = (service: string, account: string) => `${service}|${account}`;
  return {
    entries,
    get: (s, a) => Promise.resolve(entries.get(key(s, a)) ?? null),
    set: (s, a, secret) => {
      entries.set(key(s, a), secret);
      return Promise.resolve();
    },
    remove: (s, a) => Promise.resolve(entries.delete(key(s, a))),
  };
}

const SITE = { JIRA_BASE_URL: 'https://your-domain.atlassian.net', JIRA_EMAIL: 'Mia@Example.com' };

describe('jiraAccount', () => {
  it('names the entry by site and email, and needs both', () => {
    expect(jiraAccount(SITE)).toBe('your-domain.atlassian.net:mia@example.com');
    expect(() => jiraAccount({ JIRA_EMAIL: 'mia@example.com' })).toThrow(ConfigError);
    expect(() => jiraAccount({ JIRA_BASE_URL: 'not a url', JIRA_EMAIL: 'm@x.io' })).toThrow(/not a URL/);
  });
});

describe('aiqa jira login', () => {
  it('checks the token against /myself, then keeps it in the store', async () => {
    server = await startReplay(loadRecordings(RECORDINGS));
    const store = memoryStore();
    const env = parseEnv({ JIRA_BASE_URL: server.url, JIRA_EMAIL: 'mia@example.com' });
    const out = await jiraLogin('  secret-token\n', env, { store });

    expect(out).toContain('as Mia Krystof');
    expect(out).not.toContain('secret-token');
    expect([...store.entries.values()]).toEqual(['secret-token']);
    const sent = server.received.find((r) => r.path === '/rest/api/3/myself');
    expect(sent?.method).toBe('GET');
    expect(server.received.every((r) => r.method === 'GET')).toBe(true);
  });

  it('keeps nothing when Jira refuses the token', async () => {
    const store = memoryStore();
    const env = parseEnv(SITE);
    const refuse = (() =>
      Promise.resolve(new Response('{"errorMessages":["Unauthorized"]}', { status: 401 }))) as typeof fetch;
    await expect(jiraLogin('wrong', env, { store, fetch: refuse })).rejects.toThrow(/did not accept/);
    expect(store.entries.size).toBe(0);
  });

  it('says so when the store cannot save the token', async () => {
    server = await startReplay(loadRecordings(RECORDINGS));
    const store: SecretStore = {
      get: () => Promise.resolve(null),
      set: () => Promise.reject(new Error('AccessDenied')),
      remove: () => Promise.resolve(false),
    };
    const env = parseEnv({ JIRA_BASE_URL: server.url, JIRA_EMAIL: 'm@x.io' });
    await expect(jiraLogin('tok', env, { store })).rejects.toThrow(/Could not save the token.*AccessDenied/);
  });

  it('refuses an empty token and says when .env still has one', async () => {
    server = await startReplay(loadRecordings(RECORDINGS));
    const store = memoryStore();
    await expect(jiraLogin('  ', parseEnv(SITE), { store })).rejects.toThrow(/No token/);
    const env = parseEnv({ JIRA_BASE_URL: server.url, JIRA_EMAIL: 'm@x.io', JIRA_API_TOKEN: 'old' });
    expect(await jiraLogin('new', env, { store })).toMatch(/still set in \.env/);
  });
});

describe('aiqa jira logout', () => {
  it('removes the entry, and says when there was none', async () => {
    const store = memoryStore();
    await store.set(SECRET_SERVICE, jiraAccount(SITE), 'secret-token');
    expect(await jiraLogout(parseEnv(SITE), store)).toMatch(/^Removed/);
    expect(await jiraLogout(parseEnv(SITE), store)).toMatch(/^No Jira token/);
  });
});

describe('useStoredJiraToken', () => {
  it('fills a missing token from the store, and a token in .env wins', async () => {
    const store = memoryStore();
    await store.set(SECRET_SERVICE, jiraAccount(SITE), 'stored');
    const vars: NodeJS.ProcessEnv = { ...SITE };
    expect(await useStoredJiraToken(vars, store)).toBe(true);
    expect(vars.JIRA_API_TOKEN).toBe('stored');

    const set: NodeJS.ProcessEnv = { ...SITE, JIRA_API_TOKEN: 'from-env' };
    expect(await useStoredJiraToken(set, store)).toBe(false);
    expect(set.JIRA_API_TOKEN).toBe('from-env');
  });

  it('leaves the variables alone when Jira is not set up or the store cannot be read', async () => {
    const vars: NodeJS.ProcessEnv = {};
    expect(await useStoredJiraToken(vars, memoryStore())).toBe(false);
    const broken: SecretStore = {
      get: () => Promise.reject(new Error('no secret service')),
      set: () => Promise.resolve(),
      remove: () => Promise.resolve(false),
    };
    const site: NodeJS.ProcessEnv = { ...SITE };
    expect(await useStoredJiraToken(site, broken)).toBe(false);
    expect(site.JIRA_API_TOKEN).toBeUndefined();
  });
});
