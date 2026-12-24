// Structured lookups over the domain records (Phase 11, A5): before searching text, answer "which
// endpoints does the order service have?" or "which job runs weekly?" straight from
// memories/repo/domain, then let the usual search fill the rest. Both kinds of hit are cited.
//
// Why: the records are already the answer, one fact per line with the file and line it came from.
// A text search over the JSONL finds the file but ranks single lines by word counts; a lookup by
// service and kind returns exactly the records asked for. On by default for keyword-only search, where
// `pnpm rag:eval` measured a gain on both question sets (24 Dec); hybrid search needs `--lookup`.
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { REPO_ROOT } from './config';
import { multiQuerySearch, type MultiQueryOptions, type MultiQueryResult } from './rewrite';
import type { Chunk, Hit } from './types';

export const DOMAIN_DIR = 'memories/repo/domain';

/** One record as the extractors write it. Extra fields are kept out: only these are shown. */
export const domainRecordSchema = z.object({
  id: z.string().min(1),
  kind: z.string().min(1),
  name: z.string().min(1),
  summary: z.string(),
  service: z.string().optional(),
  source: z.object({ file: z.string().min(1), line: z.number().int().positive().optional() }).optional(),
  details: z.record(z.string(), z.unknown()).optional(),
});
export type DomainRecord = z.infer<typeof domainRecordSchema> & {
  /** The JSONL file it was read from, relative to the repository, and its line there. */
  file: string;
  line: number;
};

/**
 * Words in a question that name a kind of record. A question must use one of them for a lookup to
 * run at all, so a question about how to write a test never pulls in domain records.
 */
export const KIND_WORDS: Readonly<Record<string, string>> = {
  endpoint: 'endpoint',
  route: 'endpoint',
  event: 'event-schema',
  payload: 'event-schema',
  rule: 'business-rule',
  topic: 'topic',
  queue: 'topic',
  table: 'data-model',
  column: 'data-model',
  collection: 'data-model',
  state: 'state-machine',
  status: 'state-machine',
  lifecycle: 'state-machine',
  job: 'scheduled-job',
  schedule: 'scheduled-job',
  cron: 'scheduled-job',
  flag: 'config-flag',
  setting: 'config-flag',
  permission: 'permission',
  role: 'permission',
  integration: 'integration',
  glossary: 'glossary',
  depend: 'service-boundary',
};

/** Words too common to count as overlap between a question and a record. */
const STOP = new Set(
  'a an and are as at be by can do does for from has have how i in is it of on or the to what when where which who why with'.split(
    ' ',
  ),
);

/** A light stem (weekly → week, rules → rule, states → state), so a question and a record meet on the root. */
export function stem(word: string): string {
  return word.replace(/(ly|ing|s)$/, '') || word;
}

/** The question's words, lower case, stemmed, without the commonest ones. */
export function stems(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((w) => !STOP.has(w)).map(stem);
}

/** KIND_WORDS by their stems, so "rules" and "states" find their kinds too. */
const KIND_BY_STEM = new Map(Object.entries(KIND_WORDS).map(([word, kind]) => [stem(word), kind]));

/** Reads every record file in the domain folder; a line that is not a record is skipped. */
export function readDomainRecords(dir = path.join(REPO_ROOT, DOMAIN_DIR)): DomainRecord[] {
  if (!fs.existsSync(dir)) return [];
  const records: DomainRecord[] = [];
  for (const name of fs.readdirSync(dir).sort()) {
    // The summary file holds one-line digests of the same records, not records of its own.
    if (!name.endsWith('.jsonl') || name.startsWith('domain-summary')) continue;
    const file = `${DOMAIN_DIR}/${name}`;
    fs.readFileSync(path.join(dir, name), 'utf8')
      .split(/\r?\n/)
      .forEach((text, i) => {
        if (!text.trim()) return;
        let json: unknown;
        try {
          json = JSON.parse(text);
        } catch {
          return; // A broken line is the extractor's problem; the lookup uses the lines it can read.
        }
        const parsed = domainRecordSchema.safeParse(json);
        if (parsed.success) records.push({ ...parsed.data, file, line: i + 1 });
      });
  }
  return records;
}

/**
 * Every name a service goes by in a question: `@aiqa/order-service`, `order-service`, `order
 * service`. A one-word name ("web", "shared") is an everyday word too, so it counts only next to
 * "app", "service" or "package": "the web app", not "a shared step".
 */
function serviceNames(service: string): string[] {
  const names = [`@aiqa/${service}`];
  if (service.includes('-')) names.push(service, service.replaceAll('-', ' '));
  else names.push(`${service} app`, `${service} service`, `${service} package`);
  return names;
}

export interface LookupPlan {
  services: string[];
  kinds: string[];
}

/**
 * Which services and kinds a question names. A service counts only as a whole phrase ("order
 * service", not "order"), so "order lines" alone names no service.
 */
export function planLookup(question: string, records: readonly DomainRecord[]): LookupPlan {
  const lower = ` ${question.toLowerCase().replace(/[^a-z0-9@/-]+/g, ' ')} `;
  const services = [...new Set(records.map((r) => r.service).filter((s): s is string => !!s))].filter(
    (service) => serviceNames(service).some((name) => lower.includes(` ${name} `)),
  );
  const kinds = [...new Set(stems(question).flatMap((w) => KIND_BY_STEM.get(w) ?? []))];
  return { services, kinds };
}

/**
 * The records a question asks for, best first. It needs a kind word ("endpoints", "rules", "job"),
 * so a question that only mentions a service, like "how do I follow a test into the order service's
 * logs", is left to the search. With a service too: that service's records of that kind. With a kind
 * only: the records of that kind that share a word with the question beyond the kind word, so "why
 * do the agents apply rules" does not return the order service's business rules.
 */
export function lookupRecords(question: string, records: readonly DomainRecord[], max = 3): DomainRecord[] {
  const { services, kinds } = planLookup(question, records);
  if (!kinds.length) return [];
  const asked = new Set(stems(question).filter((w) => !KIND_BY_STEM.has(w)));
  const scored = records
    .filter(
      (r) => kinds.includes(r.kind) && (!services.length || (r.service && services.includes(r.service))),
    )
    .map((r) => ({
      record: r,
      overlap: new Set(stems(`${r.name} ${r.summary}`).filter((w) => asked.has(w))).size,
    }))
    .filter(({ overlap }) => services.length > 0 || overlap > 0);
  scored.sort(
    (a, b) =>
      b.overlap - a.overlap ||
      kinds.indexOf(a.record.kind) - kinds.indexOf(b.record.kind) ||
      (a.record.id < b.record.id ? -1 : 1),
  );
  return scored.slice(0, max).map((s) => s.record);
}

/** How much of a record's details is shown: enough for columns or states, never a whole dump. */
const MAX_DETAILS_CHARS = 600;

/**
 * A record as a hit, so `rag ask` and the eval cite it like any chunk: the path is the record file
 * and its line, and the text names the code it came from, so both places are cited.
 */
export function recordHit(record: DomainRecord, score = 1): Hit {
  const details =
    record.details && Object.keys(record.details).length
      ? `\nDetails: ${JSON.stringify(record.details).slice(0, MAX_DETAILS_CHARS)}`
      : '';
  const from = record.source
    ? `\nFrom: ${record.source.file}${record.source.line ? `:${record.source.line}` : ''}`
    : '';
  const chunk: Chunk = {
    id: `lookup:${record.id}`,
    path: record.file,
    source: 'domain',
    heading: `${record.kind}: ${record.name}`,
    text: `${record.name}${record.service ? ` (${record.service})` : ''}: ${record.summary}${from}${details}`,
    hash: record.id,
    trust: 'trusted',
    line: record.line,
  };
  return { chunk, score };
}

export interface LookupSearchOptions extends MultiQueryOptions {
  /** The records to look in; read from memories/repo/domain when left out. */
  records?: readonly DomainRecord[];
  /** At most this many records before the search hits (default 3), so the search keeps room. */
  maxRecords?: number;
  /**
   * true: always look records up. false: never. Left out: only when the search ran on keywords alone,
   * where the eval showed a gain; with vectors it has not been measured, so the search stands.
   */
  lookup?: boolean;
}

export interface LookupSearchResult extends MultiQueryResult {
  /** How many of the hits came from the lookup: they come first. */
  lookedUp: number;
}

/**
 * The best passage of each file, in order: five results then name five files, not one long guide
 * three times. A JSONL file keeps every hit, since each of its lines is a fact of its own.
 */
export function onePerFile(hits: readonly Hit[]): Hit[] {
  const seen = new Set<string>();
  return hits.filter(({ chunk }) => {
    if (chunk.kind === 'jsonl') return true;
    if (seen.has(chunk.path)) return false;
    seen.add(chunk.path);
    return true;
  });
}

/**
 * Looks the question up in the domain records, then searches, and returns the records first and
 * the search hits after them, each place once. A filter that leaves out the domain source leaves the
 * lookup out too, so `--source` means the same with it on. The records are trusted repository text.
 */
export async function lookupThenSearch(options: LookupSearchOptions): Promise<LookupSearchResult> {
  const { records, maxRecords, lookup, ...base } = options;
  const topK = base.topK ?? 6;
  // With a rewriter the search runs over every wording; without one it is the plain search.
  // On keywords alone the list is made from more candidates, with one passage per file: measured on both
  // question sets (24 Dec). `rag ask` does not come this way: a model may need two parts of one page.
  const wide = await multiQuerySearch({ ...base, topK: Math.max(base.candidates ?? 20, topK) });
  const listed = wide.mode === 'keyword' ? onePerFile(wide.hits) : wide.hits;
  const found = { ...wide, hits: listed.slice(0, topK) };
  const wanted = lookup ?? found.mode === 'keyword';
  const allowed = wanted && (!base.filter?.sources?.length || base.filter.sources.includes('domain'));
  const picked = allowed
    ? lookupRecords(base.query, records ?? readDomainRecords(), Math.min(maxRecords ?? 3, topK))
    : [];
  if (!picked.length) return { ...found, lookedUp: 0 };
  // The search ran with the plain topK, so the records push its last hits out rather than add to them.
  const lookups = picked.map((r) => recordHit(r));
  const seen = new Set(lookups.map((h) => `${h.chunk.path}:${h.chunk.line}`));
  const rest = found.hits.filter((h) => !seen.has(`${h.chunk.path}:${h.chunk.line}`));
  return { ...found, hits: [...lookups, ...rest].slice(0, topK), lookedUp: lookups.length };
}
