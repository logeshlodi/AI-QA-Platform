// Unit tests for aiqa rag sync: fetching the sources RAG_SOURCES names, against recorded answers.
import { loadRecordings, startReplay, type ReplayServer } from '@aiqa/integrations';
import { ConfigError, parseEnv } from '@aiqa/shared';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { sourcesToSync, syncKnowledge } from '../src/commands/knowledge';

const RECORDINGS = path.join(__dirname, '..', '..', 'integrations', 'recordings');
let server: ReplayServer | undefined;

afterEach(async () => {
  await server?.close();
  server = undefined;
});

const site = (url: string, extra: Record<string, string> = {}) =>
  parseEnv({
    JIRA_BASE_URL: url,
    JIRA_EMAIL: 'tester@example.com',
    JIRA_API_TOKEN: 'fake-jira-token',
    ...extra,
  });

describe('aiqa rag sync', () => {
  it('syncs the sources RAG_SOURCES names when none are given', () => {
    expect(sourcesToSync([], parseEnv({ RAG_SOURCES: 'confluence,jira' }))).toEqual(['confluence', 'jira']);
    expect(sourcesToSync(['wiki'], parseEnv({ RAG_SOURCES: 'jira' }))).toEqual(['wiki']);
    expect(() => sourcesToSync([], parseEnv({}))).toThrow(ConfigError);
  });

  it('fetches Jira issues and says when the index will leave them out', async () => {
    server = await startReplay(loadRecordings(path.join(RECORDINGS, 'jira')));
    const dir = mkdtempSync(path.join(tmpdir(), 'aiqa-sync-'));
    const out = await syncKnowledge(['jira'], {}, site(server.url, { RAG_JIRA_JQL: 'project = SHOP' }), {
      dir,
    });
    expect(out).toContain(`jira: 2 new or changed, 0 unchanged (${path.join(dir, 'jira')})`);
    expect(out).toContain('jira is not in RAG_SOURCES');
    expect(out).toMatch(/Next: pnpm aiqa rag index$/);
  });

  it('fetches Confluence pages with the Jira site and says nothing more when the source is on', async () => {
    server = await startReplay(loadRecordings(path.join(RECORDINGS, 'confluence')));
    const env = site(server.url, { RAG_CONFLUENCE_SPACES: 'ENG', RAG_SOURCES: 'confluence' });
    const out = await syncKnowledge([], {}, env, { dir: mkdtempSync(path.join(tmpdir(), 'aiqa-sync-')) });
    expect(out).toContain('confluence: 2 new or changed');
    expect(out).not.toContain('is not in RAG_SOURCES');
  });

  it('names the missing setting', async () => {
    await expect(syncKnowledge(['jira'], {}, parseEnv({}))).rejects.toThrow(/JIRA_BASE_URL/);
    await expect(syncKnowledge(['jira'], {}, site('https://your-site.atlassian.net'))).rejects.toThrow(
      /RAG_JIRA_JQL/,
    );
  });
});
