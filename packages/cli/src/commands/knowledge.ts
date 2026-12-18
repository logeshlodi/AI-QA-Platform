// `aiqa rag sync`: fetches tracker knowledge (Jira issues, Confluence pages, the GitHub Wiki) into
// `.aiqa/knowledge/` for `rag index` to read (Phase 12, I2). Reads only, and only from the hosts in
// .env; the index takes a source only when RAG_SOURCES names it.
import {
  allowedHosts,
  formatSyncReport,
  formatWikiReport,
  integrationSettings,
  syncConfluenceKnowledge,
  syncJiraKnowledge,
  syncWiki,
} from '@aiqa/integrations';
import { KNOWLEDGE_DIR, knowledgeSourcesFrom, REPO_ROOT, type KnowledgeSourceName } from '@aiqa/rag-engine';
import { ConfigError, type Env } from '@aiqa/shared';
import path from 'node:path';

export interface SyncFlags {
  /** Fetch everything again and drop what the service no longer returns. */
  full?: boolean;
}

export interface SyncDeps {
  /** Injected in tests: the replay server stands in for the services. */
  fetch?: typeof fetch;
  /** Where the caches go; the repository's `.aiqa/knowledge` by default. */
  dir?: string;
  repoRoot?: string;
}

/** The sources a sync covers: the ones named, or else every one RAG_SOURCES names. */
export function sourcesToSync(named: string[], env: Env): KnowledgeSourceName[] {
  const sources = knowledgeSourcesFrom(named.length ? named.join(',') : env.RAG_SOURCES);
  if (!sources.length)
    throw new ConfigError(
      'Name the sources to sync (jira, confluence, wiki), or list them in RAG_SOURCES in .env.',
    );
  return sources;
}

function spaces(env: Env): string[] {
  return (env.RAG_CONFLUENCE_SPACES ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

async function syncOne(source: KnowledgeSourceName, flags: SyncFlags, env: Env, deps: SyncDeps) {
  const dir = path.join(deps.dir ?? KNOWLEDGE_DIR, source);
  if (source === 'wiki')
    return formatWikiReport(
      await syncWiki({ url: env.RAG_WIKI_URL, dir, repoRoot: deps.repoRoot ?? REPO_ROOT }),
    );
  const settings = integrationSettings(env);
  if (!settings.jira)
    throw new ConfigError(
      `${source} needs the Jira site: set JIRA_BASE_URL, JIRA_EMAIL and JIRA_API_TOKEN in .env.`,
    );
  const options = {
    dir,
    full: flags.full,
    allowedHosts: allowedHosts(settings),
    ...(deps.fetch ? { fetch: deps.fetch } : {}),
  };
  if (source === 'jira') {
    if (!env.RAG_JIRA_JQL)
      throw new ConfigError('jira: set RAG_JIRA_JQL in .env to the issues to index (a JQL query).');
    return formatSyncReport(await syncJiraKnowledge(settings.jira, env.RAG_JIRA_JQL, options));
  }
  return formatSyncReport(await syncConfluenceKnowledge(settings.jira, spaces(env), options));
}

/** Syncs each source in turn and says what changed; a source left out of RAG_SOURCES gets a note. */
export async function syncKnowledge(
  named: string[],
  flags: SyncFlags,
  env: Env,
  deps: SyncDeps = {},
): Promise<string> {
  const sources = sourcesToSync(named, env);
  const indexed = knowledgeSourcesFrom(env.RAG_SOURCES);
  const lines: string[] = [];
  for (const source of sources) {
    lines.push(await syncOne(source, flags, env, deps));
    if (!indexed.includes(source))
      lines.push(`  ${source} is not in RAG_SOURCES, so rag index leaves it out until you add it.`);
  }
  lines.push('Next: pnpm aiqa rag index');
  return lines.join('\n');
}
