// Unit tests for syncing Jira and Confluence into the knowledge sources, incrementally and with a
// cache.
import { ConfigError, parseEnv } from '@aiqa/shared';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  KnowledgeCache,
  allowedHosts,
  checkWikiSource,
  formatSyncReport,
  formatWikiReport,
  incrementalJql,
  integrationSettings,
  itemFileName,
  loadRecordings,
  nextCursor,
  startReplay,
  syncConfluenceKnowledge,
  syncJiraKnowledge,
  syncWiki,
  wikiUrlFor,
  type ReplayServer,
} from '../src';

const RECORDINGS = path.join(__dirname, '..', 'recordings');
let server: ReplayServer | undefined;

afterEach(async () => {
  await server?.close();
  server = undefined;
});

async function site(folder: 'jira' | 'confluence') {
  server = await startReplay(loadRecordings(path.join(RECORDINGS, folder)));
  const settings = integrationSettings(
    parseEnv({
      JIRA_BASE_URL: server.url,
      JIRA_EMAIL: 'tester@example.com',
      JIRA_API_TOKEN: 'fake-jira-token',
    }),
  );
  return { jira: settings.jira!, hosts: allowedHosts(settings), server };
}

const tmp = (name: string) => mkdtempSync(path.join(tmpdir(), `aiqa-${name}-`));

describe('incrementalJql', () => {
  it('takes the whole query on a first sync, oldest change first', () => {
    expect(incrementalJql('project = SHOP ORDER BY created DESC', undefined)).toBe(
      '(project = SHOP) ORDER BY updated ASC',
    );
  });

  it('narrows to changes since the day before the last sync', () => {
    expect(incrementalJql('project = SHOP', '2026-12-10T00:30:00.000Z')).toBe(
      '(project = SHOP) AND updated >= "2026-12-09" ORDER BY updated ASC',
    );
  });

  it('refuses an empty query and names the setting', () => {
    expect(() => incrementalJql('  ', undefined)).toThrow(/RAG_JIRA_JQL/);
  });
});

describe('syncJiraKnowledge', () => {
  it('reads every page of the search into one file per issue', async () => {
    const { jira, hosts } = await site('jira');
    const dir = tmp('jira');
    const report = await syncJiraKnowledge(jira, 'project = SHOP', { dir, allowedHosts: hosts });
    expect(report).toMatchObject({ source: 'jira', written: 2, unchanged: 0, removed: 0 });
    const items = new KnowledgeCache(dir).items();
    expect([...items.keys()].sort()).toEqual(['SHOP-12', 'SHOP-14']);
    const shop12 = items.get('SHOP-12')!;
    expect(shop12.title).toBe('SHOP-12 Cart badge shows the number of items');
    expect(shop12.url).toBe(`${server!.url}/browse/SHOP-12`);
    expect(shop12.body).toContain('Type: Story · Status: To Do · Labels: checkout');
    expect(shop12.body).toContain('hides at zero');
    expect(server!.unmatched).toEqual([]);
    // Reads only.
    expect(server!.received.every((r) => r.method === 'GET')).toBe(true);
  });

  it('asks only for recent changes the second time, and keeps what did not change', async () => {
    const { jira, hosts } = await site('jira');
    const dir = tmp('jira');
    const now = () => new Date('2026-12-18T10:00:00.000Z');
    await syncJiraKnowledge(jira, 'project = SHOP', { dir, allowedHosts: hosts, now });
    const again = await syncJiraKnowledge(jira, 'project = SHOP', { dir, allowedHosts: hosts, now });
    expect(again).toMatchObject({ written: 0, unchanged: 2 });
    expect(server!.received.at(-2)!.query.jql).toBe(
      '(project = SHOP) AND updated >= "2026-12-17" ORDER BY updated ASC',
    );
  });

  it('drops an issue the query no longer returns only on a full sync', async () => {
    const { jira, hosts } = await site('jira');
    const dir = tmp('jira');
    const cache = new KnowledgeCache(dir);
    cache.put({
      source: 'jira',
      id: 'SHOP-1',
      title: 'SHOP-1 Gone',
      url: 'x',
      updated: '2026-01-01T00:00:00.000Z',
      format: 'markdown',
      body: '',
    });
    await syncJiraKnowledge(jira, 'project = SHOP', { dir, allowedHosts: hosts });
    expect(cache.items().has('SHOP-1')).toBe(true);
    const full = await syncJiraKnowledge(jira, 'project = SHOP', { dir, allowedHosts: hosts, full: true });
    expect(full.removed).toBe(1);
    expect(cache.items().has('SHOP-1')).toBe(false);
  });

  it('refuses a host outside the allow-list', async () => {
    const { jira } = await site('jira');
    await expect(
      syncJiraKnowledge(jira, 'project = SHOP', { dir: tmp('jira'), allowedHosts: ['elsewhere.example'] }),
    ).rejects.toThrow();
  });
});

describe('syncConfluenceKnowledge', () => {
  it('lists the space, then fetches the body of each new page', async () => {
    const { jira, hosts } = await site('confluence');
    const dir = tmp('confluence');
    const report = await syncConfluenceKnowledge(jira, ['ENG'], { dir, allowedHosts: hosts });
    expect(report).toMatchObject({ source: 'confluence', written: 2, unchanged: 0, removed: 0 });
    const page = new KnowledgeCache(dir).items().get('98765')!;
    expect(page).toMatchObject({ title: 'Checkout test strategy', version: 3, format: 'html' });
    expect(page.url).toBe(`${server!.url}/wiki/spaces/ENG/pages/98765/Checkout+test+strategy`);
    expect(page.body).toContain('<h2>Scope</h2>');
    expect(server!.unmatched).toEqual([]);
  });

  it('skips a page whose version did not change and drops one the space no longer lists', async () => {
    const { jira, hosts } = await site('confluence');
    const dir = tmp('confluence');
    await syncConfluenceKnowledge(jira, ['ENG'], { dir, allowedHosts: hosts });
    new KnowledgeCache(dir).put({
      source: 'confluence',
      id: '11111',
      title: 'Deleted page',
      url: 'x',
      updated: '2026-01-01T00:00:00.000Z',
      version: 1,
      format: 'html',
      body: '',
    });
    const before = server!.received.length;
    const again = await syncConfluenceKnowledge(jira, ['ENG'], { dir, allowedHosts: hosts });
    expect(again).toMatchObject({ written: 0, unchanged: 2, removed: 1 });
    // The space and its two list pages, and no page bodies.
    expect(server!.received.slice(before).map((r) => r.path)).not.toContain('/wiki/api/v2/pages/98765');
  });

  it('says which setting is missing', async () => {
    const { jira, hosts } = await site('confluence');
    await expect(
      syncConfluenceKnowledge(jira, [], { dir: tmp('confluence'), allowedHosts: hosts }),
    ).rejects.toThrow(/RAG_CONFLUENCE_SPACES/);
    await expect(
      syncConfluenceKnowledge(jira, ['NOPE'], { dir: tmp('confluence'), allowedHosts: hosts }),
    ).rejects.toBeInstanceOf(Error);
  });

  it('reads the cursor out of the next link', () => {
    expect(nextCursor('/wiki/api/v2/spaces/1/pages?cursor=abc&limit=50')).toBe('abc');
    expect(nextCursor(undefined)).toBeUndefined();
  });
});

describe('the cache', () => {
  it('keeps item ids to safe file names', () => {
    expect(itemFileName('SHOP-12')).toBe('SHOP-12.json');
    expect(itemFileName('../../etc/passwd')).toBe('.._.._etc_passwd.json');
  });

  it('formats a report in one line', () => {
    expect(formatSyncReport({ source: 'jira', written: 2, unchanged: 5, removed: 1, dir: 'd' })).toBe(
      'jira: 2 new or changed, 5 unchanged, 1 removed (d)',
    );
  });
});

// Most of these tests spawn about ten git processes against real repositories. On Windows, with
// the whole unit suite running in parallel, that takes longer than Vitest's 5-second default
// (Jenkins build 163), so the group gets 30 seconds.
describe('the wiki', { timeout: 30_000 }, () => {
  it('finds the wiki next to the repository, from either remote form', () => {
    expect(wikiUrlFor('git@github.com:acme/shop.git')).toBe('https://github.com/acme/shop.wiki.git');
    expect(wikiUrlFor('https://github.com/acme/shop.git')).toBe('https://github.com/acme/shop.wiki.git');
    expect(() => wikiUrlFor('ssh://git@github.com/acme/shop')).toThrow(ConfigError);
  });

  it('refuses git transports that could run a command', () => {
    expect(() => checkWikiSource('ext::sh -c touch% /tmp/x')).toThrow(ConfigError);
    expect(() => checkWikiSource('file:///tmp/wiki.git')).toThrow(ConfigError);
    expect(() => checkWikiSource('/tmp/wiki.git')).not.toThrow();
  });

  it('clones the wiki once, then moves to the newest commit', async () => {
    const root = tmp('wiki');
    const work = path.join(root, 'work');
    mkdirSync(work);
    const git = (args: string[], cwd = work) =>
      execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], {
        cwd,
        encoding: 'utf8',
      });
    git(['init', '-q', '-b', 'main']);
    writeFileSync(path.join(work, 'Home.md'), '# Home\n');
    git(['add', '.']);
    git(['commit', '-q', '-m', 'first']);
    const bare = path.join(root, 'shop.wiki.git');
    git(['clone', '-q', '--bare', work, bare], root);

    const dir = path.join(root, 'knowledge', 'wiki');
    const first = await syncWiki({ url: bare, dir, repoRoot: root });
    expect(first.before).toBeUndefined();
    expect(readFileSync(path.join(dir, 'Home.md'), 'utf8')).toBe('# Home\n');
    expect(formatWikiReport(first)).toMatch(/^wiki: cloned at [0-9a-f]{7}/);

    writeFileSync(path.join(work, 'Testing.md'), '# Testing\n');
    git(['add', '.']);
    git(['commit', '-q', '-m', 'second']);
    git(['push', '-q', bare, 'main']);
    const second = await syncWiki({ url: bare, dir, repoRoot: root });
    expect(second.before).toBe(first.commit);
    expect(second.commit).not.toBe(first.commit);
    expect(existsSync(path.join(dir, 'Testing.md'))).toBe(true);

    const third = await syncWiki({ url: bare, dir, repoRoot: root });
    expect(formatWikiReport(third)).toMatch(/^wiki: unchanged at/);
  });

  it('keeps the pages as committed where git turns LF into CRLF (Windows)', async () => {
    const root = tmp('wiki');
    const work = path.join(root, 'work');
    mkdirSync(work);
    const git = (args: string[], cwd = work) =>
      execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], {
        cwd,
        encoding: 'utf8',
      });
    git(['init', '-q', '-b', 'main']);
    writeFileSync(path.join(work, 'Home.md'), '# Home\n');
    git(['add', '.']);
    git(['commit', '-q', '-m', 'first']);
    const bare = path.join(root, 'shop.wiki.git');
    git(['clone', '-q', '--bare', work, bare], root);

    // Git for Windows installs with core.autocrlf=true in its global settings; the same setting
    // converts on Linux too.
    const globalConfig = path.join(root, 'gitconfig');
    writeFileSync(globalConfig, '[core]\n\tautocrlf = true\n');
    vi.stubEnv('GIT_CONFIG_GLOBAL', globalConfig);
    try {
      const dir = path.join(root, 'knowledge', 'wiki');
      await syncWiki({ url: bare, dir, repoRoot: root });
      expect(readFileSync(path.join(dir, 'Home.md'), 'utf8')).toBe('# Home\n');

      writeFileSync(path.join(work, 'Home.md'), '# Home\n\nMore.\n');
      git(['commit', '-q', '-am', 'second']);
      git(['push', '-q', bare, 'main']);
      await syncWiki({ url: bare, dir, repoRoot: root });
      expect(readFileSync(path.join(dir, 'Home.md'), 'utf8')).toBe('# Home\n\nMore.\n');
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('says how to turn the wiki on when there is none', async () => {
    const root = tmp('wiki');
    await expect(
      syncWiki({ url: path.join(root, 'missing.wiki.git'), dir: path.join(root, 'w'), repoRoot: root }),
    ).rejects.toThrow(/Turn the wiki on/);
  });
});
