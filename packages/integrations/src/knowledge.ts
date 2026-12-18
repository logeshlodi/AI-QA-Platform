import { ConfigError } from '@aiqa/shared';
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { adfToText } from './adf';
import { IntegrationClient, type ClientOptions } from './http';
import type { ServiceSettings } from './settings';

/**
 * Knowledge from the trackers for the knowledge index (Phase 12, I2): Jira issues and Confluence
 * pages, fetched with reads only and kept as one JSON file per item under `.aiqa/knowledge/<source>/`
 * (git-ignored). The index reads that folder (rag-engine's `sources/knowledge.ts`), so `rag index`
 * stays fast and offline, and a sync fetches only what changed since the last one:
 *
 * - Jira: issues updated since the day before the last sync (a day's margin, so the site's time zone
 *   cannot hide an edit), oldest first. A deleted issue stays until a `full` sync.
 * - Confluence: the space's page list (titles and versions only), then the body of each page whose
 *   version is new. The list is complete each time, so a deleted page leaves the cache at once.
 *
 * What a tracker holds was written by other people, so the index marks every item untrusted.
 */
export const KNOWLEDGE_SOURCES = ['jira', 'confluence', 'wiki'] as const;
export type KnowledgeSource = (typeof KNOWLEDGE_SOURCES)[number];

/** One cached item: what the index reads. `html` bodies are turned into Markdown when indexed. */
export const knowledgeItemSchema = z.object({
  source: z.enum(['jira', 'confluence']),
  id: z.string().min(1),
  title: z.string(),
  url: z.string(),
  /** When the item last changed, as the service says (ISO 8601). */
  updated: z.string(),
  /** Confluence's version number; Jira items have none. */
  version: z.number().int().optional(),
  format: z.enum(['markdown', 'html']),
  body: z.string(),
});
export type KnowledgeItem = z.infer<typeof knowledgeItemSchema>;

const stateSchema = z.object({ syncedAt: z.string().optional() });
const STATE_FILE = '.state.json';

export interface SyncReport {
  source: KnowledgeSource;
  /** Items written because they are new or changed. */
  written: number;
  unchanged: number;
  removed: number;
  /** Where the cache is. */
  dir: string;
}

/** A file name for an item id: letters, digits, dash, dot and underscore only. */
export function itemFileName(id: string): string {
  return `${id.replace(/[^\w.-]/g, '_')}.json`;
}

/** The cache of one source: a folder of item files and a state file. */
export class KnowledgeCache {
  constructor(readonly dir: string) {}

  state(): z.infer<typeof stateSchema> {
    try {
      return stateSchema.parse(JSON.parse(readFileSync(path.join(this.dir, STATE_FILE), 'utf8')));
    } catch {
      return {};
    }
  }

  saveState(state: z.infer<typeof stateSchema>): void {
    this.write(STATE_FILE, state);
  }

  /** Every cached item, keyed by id. A file that is not a valid item is left out. */
  items(): Map<string, KnowledgeItem> {
    const out = new Map<string, KnowledgeItem>();
    let names: string[];
    try {
      names = readdirSync(this.dir);
    } catch {
      return out;
    }
    for (const name of names) {
      if (name === STATE_FILE || !name.endsWith('.json')) continue;
      try {
        const item = knowledgeItemSchema.parse(JSON.parse(readFileSync(path.join(this.dir, name), 'utf8')));
        out.set(item.id, item);
      } catch {
        // Not an item: a sync rewrites it, and the index skips it.
      }
    }
    return out;
  }

  put(item: KnowledgeItem): void {
    this.write(itemFileName(item.id), item);
  }

  remove(id: string): void {
    rmSync(path.join(this.dir, itemFileName(id)), { force: true });
  }

  /** Written to a temporary file first, so a sync that stops half way leaves no broken file. */
  private write(name: string, value: unknown): void {
    mkdirSync(this.dir, { recursive: true });
    const file = path.join(this.dir, name);
    writeFileSync(`${file}.tmp`, `${JSON.stringify(value, null, 2)}\n`);
    renameSync(`${file}.tmp`, file);
  }
}

/** Keeps each item whose content changed and counts the rest. */
function store(cache: KnowledgeCache, items: readonly KnowledgeItem[], known: Map<string, KnowledgeItem>) {
  let written = 0;
  let unchanged = 0;
  for (const item of items) {
    const before = known.get(item.id);
    if (before && JSON.stringify(before) === JSON.stringify(item)) unchanged++;
    else {
      cache.put(item);
      written++;
    }
  }
  return { written, unchanged };
}

function siteUrl(settings: ServiceSettings, relative: string): string {
  return new URL(`${settings.baseUrl.pathname.replace(/\/$/, '')}${relative}`, settings.baseUrl).toString();
}

/** The most pages of results a sync reads, so a query that matches a whole site cannot run for ever. */
export const MAX_PAGES = 40;

// ---------------------------------------------------------------------------------------------- Jira

const searchSchema = z.object({
  issues: z.array(
    z.object({
      key: z.string(),
      fields: z
        .object({
          summary: z.string().optional(),
          description: z.unknown().optional(),
          updated: z.string(),
          status: z.object({ name: z.string() }).optional(),
          issuetype: z.object({ name: z.string() }).optional(),
          labels: z.array(z.string()).optional(),
        })
        .loose(),
    }),
  ),
  nextPageToken: z.string().nullish(),
  isLast: z.boolean().optional(),
});
type SearchIssue = z.infer<typeof searchSchema>['issues'][number];

export interface KnowledgeSyncOptions extends Omit<ClientOptions, 'send'> {
  /** The source's cache folder (`.aiqa/knowledge/jira`). */
  dir: string;
  /** Fetch everything and drop cached items the service no longer returns. */
  full?: boolean;
  /** Injected in tests. */
  now?: () => Date;
}

/** The query a sync runs: the person's JQL, narrowed to recent changes after the first sync. */
export function incrementalJql(jql: string, syncedAt: string | undefined): string {
  const base = jql.trim();
  if (!base) throw new ConfigError('jira: give a JQL query for the issues to index (RAG_JIRA_JQL).');
  // ORDER BY in the person's query would clash with ours.
  const orderBy = /\border\s+by\b/i.exec(base);
  const where = orderBy ? base.slice(0, orderBy.index).trim() : base;
  if (!syncedAt) return `(${where}) ORDER BY updated ASC`;
  const day = new Date(Date.parse(syncedAt) - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  return `(${where}) AND updated >= "${day}" ORDER BY updated ASC`;
}

function jiraItem(settings: ServiceSettings, issue: SearchIssue): KnowledgeItem {
  const f = issue.fields;
  const facts = [
    f.issuetype ? `Type: ${f.issuetype.name}` : '',
    f.status ? `Status: ${f.status.name}` : '',
    f.labels?.length ? `Labels: ${f.labels.join(', ')}` : '',
  ].filter(Boolean);
  const description = adfToText(f.description);
  return {
    source: 'jira',
    id: issue.key,
    title: `${issue.key} ${f.summary ?? ''}`.trim(),
    url: siteUrl(settings, `/browse/${issue.key}`),
    updated: f.updated,
    format: 'markdown',
    body: [facts.join(' · '), description].filter(Boolean).join('\n\n'),
  };
}

/** Fetches the issues a JQL query matches into the cache. Reads only. */
export async function syncJiraKnowledge(
  settings: ServiceSettings,
  jql: string,
  options: KnowledgeSyncOptions,
): Promise<SyncReport> {
  if (settings.name !== 'jira') throw new ConfigError(`The Jira loader needs the jira settings.`);
  const client = new IntegrationClient(settings, { ...options, send: false });
  const cache = new KnowledgeCache(options.dir);
  const startedAt = (options.now ?? (() => new Date()))().toISOString();
  const query = incrementalJql(jql, options.full ? undefined : cache.state().syncedAt);
  const fetched: KnowledgeItem[] = [];
  let token: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const outcome = await client.request(
      {
        method: 'GET',
        path: '/rest/api/3/search/jql',
        query: {
          jql: query,
          fields: 'summary,description,updated,status,issuetype,labels',
          maxResults: '50',
          ...(token ? { nextPageToken: token } : {}),
        },
      },
      searchSchema,
    );
    if (!outcome.sent) throw new Error('jira: a read is always sent');
    fetched.push(...outcome.data.issues.map((issue) => jiraItem(settings, issue)));
    token = outcome.data.nextPageToken ?? undefined;
    if (!token || outcome.data.isLast) break;
  }
  const known = cache.items();
  const { written, unchanged } = store(cache, fetched, known);
  let removed = 0;
  if (options.full) {
    const seen = new Set(fetched.map((i) => i.id));
    for (const id of known.keys())
      if (!seen.has(id)) {
        cache.remove(id);
        removed++;
      }
  }
  cache.saveState({ syncedAt: startedAt });
  return { source: 'jira', written, unchanged, removed, dir: options.dir };
}

// ---------------------------------------------------------------------------------------- Confluence

const spacesSchema = z.object({ results: z.array(z.object({ id: z.string(), key: z.string() })) });
const pageSummary = z.object({
  id: z.string(),
  title: z.string(),
  version: z.object({ number: z.number().int(), createdAt: z.string() }),
  _links: z.object({ webui: z.string().optional() }).loose().optional(),
});
const pageListSchema = z.object({
  results: z.array(pageSummary),
  _links: z.object({ next: z.string().optional() }).loose().optional(),
});
const pageSchema = pageSummary.extend({
  body: z.object({ storage: z.object({ value: z.string() }) }),
});

/** The cursor in a `_links.next` such as `/wiki/api/v2/spaces/1/pages?cursor=abc&limit=50`. */
export function nextCursor(next: string | undefined): string | undefined {
  if (!next) return undefined;
  const query = next.indexOf('?');
  if (query < 0) return undefined;
  return new URLSearchParams(next.slice(query + 1)).get('cursor') ?? undefined;
}

async function listSpacePages(client: IntegrationClient, spaceKey: string) {
  const space = await client.request(
    { method: 'GET', path: '/wiki/api/v2/spaces', query: { keys: spaceKey } },
    spacesSchema,
  );
  if (!space.sent) throw new Error('confluence: a read is always sent');
  const id = space.data.results.find((s) => s.key === spaceKey)?.id;
  if (!id) throw new ConfigError(`confluence: no space with the key ${spaceKey} on this site.`);
  const pages: z.infer<typeof pageSummary>[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const list = await client.request(
      {
        method: 'GET',
        path: `/wiki/api/v2/spaces/${encodeURIComponent(id)}/pages`,
        query: { limit: '50', status: 'current', ...(cursor ? { cursor } : {}) },
      },
      pageListSchema,
    );
    if (!list.sent) throw new Error('confluence: a read is always sent');
    pages.push(...list.data.results);
    cursor = nextCursor(list.data._links?.next);
    if (!cursor) break;
  }
  return pages;
}

/**
 * Fetches the pages of the named spaces into the cache. Reads only. Confluence Cloud lives on the
 * Jira site (`/wiki`), so it uses the Jira settings and needs no other host or token.
 */
export async function syncConfluenceKnowledge(
  settings: ServiceSettings,
  spaceKeys: readonly string[],
  options: KnowledgeSyncOptions,
): Promise<SyncReport> {
  if (settings.name !== 'jira')
    throw new ConfigError('The Confluence loader uses the jira settings: Confluence is on the same site.');
  if (!spaceKeys.length)
    throw new ConfigError('confluence: name the spaces to index (RAG_CONFLUENCE_SPACES, like ENG,QA).');
  const client = new IntegrationClient(settings, { ...options, send: false });
  const cache = new KnowledgeCache(options.dir);
  const known = cache.items();
  const seen = new Set<string>();
  let written = 0;
  let unchanged = 0;
  for (const key of spaceKeys) {
    for (const summary of await listSpacePages(client, key)) {
      seen.add(summary.id);
      const before = known.get(summary.id);
      if (!options.full && before?.version === summary.version.number) {
        unchanged++;
        continue;
      }
      const page = await client.request(
        {
          method: 'GET',
          path: `/wiki/api/v2/pages/${encodeURIComponent(summary.id)}`,
          query: { 'body-format': 'storage' },
        },
        pageSchema,
      );
      if (!page.sent) throw new Error('confluence: a read is always sent');
      const p = page.data;
      cache.put({
        source: 'confluence',
        id: p.id,
        title: p.title,
        url: siteUrl(settings, `/wiki${p._links?.webui ?? `/pages/${p.id}`}`),
        updated: p.version.createdAt,
        version: p.version.number,
        format: 'html',
        body: p.body.storage.value,
      });
      written++;
    }
  }
  let removed = 0;
  for (const id of known.keys())
    if (!seen.has(id)) {
      cache.remove(id);
      removed++;
    }
  cache.saveState({ syncedAt: (options.now ?? (() => new Date()))().toISOString() });
  return { source: 'confluence', written, unchanged, removed, dir: options.dir };
}

/** One line per sync, for the command line. */
export function formatSyncReport(report: SyncReport): string {
  const parts = [`${report.written} new or changed`, `${report.unchanged} unchanged`];
  if (report.removed) parts.push(`${report.removed} removed`);
  return `${report.source}: ${parts.join(', ')} (${report.dir})`;
}
