// Query rewriting and multi-query retrieval (Phase 11, A5): search with a few other wordings of the
// question as well as the question itself, and merge the lists by reciprocal rank fusion.
//
// Why: a question and the passage that answers it often use different words ("flaky" in the
// question, "intermittent" in the doc; "runStore" in code, "run store" in prose). Keyword search
// misses those, and on a keyword-only index nothing else catches them. Off by default: the Phase 10
// defaults were measured, and an option is kept on only where `pnpm rag:eval` shows it helps.
import type { LlmProvider } from '@aiqa/ai-engine';
import { z } from 'zod';
import { rerankHits, type Reranker } from './rerank';
import { rrf, search, type SearchOptions, type SearchResult } from './search';
import type { Hit } from './types';

/** Other wordings of a query, not including the query itself. */
export type QueryRewriter = (query: string) => Promise<string[]>;

export const REWRITE_MODES = ['none', 'rules', 'model'] as const;
export type RewriteMode = (typeof REWRITE_MODES)[number];

/** At most this many extra wordings: each one is one more search, so the cost grows with it. */
export const MAX_REWRITES = 3;

/**
 * Words people use for the same thing in testing work. Each key is one lower-case word; its value
 * is what to search for instead. Kept small on purpose: a wrong synonym only adds noise.
 */
export const TESTING_SYNONYMS: Readonly<Record<string, string>> = {
  flaky: 'intermittent',
  intermittent: 'flaky',
  e2e: 'end-to-end',
  locator: 'selector',
  selector: 'locator',
  a11y: 'accessibility',
  accessibility: 'a11y',
  perf: 'performance',
  auth: 'authentication',
  ci: 'pipeline',
  db: 'database',
  repo: 'repository',
  env: 'environment',
  config: 'configuration',
  deps: 'dependencies',
  docs: 'documentation',
  k8s: 'kubernetes',
};

/** Splits code names into words: `runStore` → `run Store`, `order-service` → `order service`. */
export function splitIdentifiers(text: string): string {
  return text.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/(\w)[-_](?=\w)/g, '$1 ');
}

/** The query with each glossary word swapped for its partner, or undefined when none is there. */
export function swapSynonyms(text: string): string | undefined {
  let changed = false;
  // Splitting on non-word runs keeps the separators, so the query is rebuilt exactly as it was.
  const swapped = text
    .split(/(\W+)/)
    .map((part) => {
      const partner = TESTING_SYNONYMS[part.toLowerCase()];
      if (!partner) return part;
      changed = true;
      return partner;
    })
    .join('');
  return changed ? swapped : undefined;
}

/** Keeps each wording once (ignoring case and spacing), leaves out the query itself, and caps it. */
export function distinctRewrites(query: string, candidates: readonly string[], max = MAX_REWRITES): string[] {
  const key = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();
  const seen = new Set([key(query)]);
  const out: string[] = [];
  for (const candidate of candidates) {
    const k = key(candidate);
    if (!k || seen.has(k)) continue;
    seen.add(k);
    out.push(candidate.trim());
    if (out.length === max) break;
  }
  return out;
}

/** The rules-only rewriter: code names split into words, and testing synonyms swapped. */
export const rulesRewriter: QueryRewriter = async (query) => {
  const split = splitIdentifiers(query);
  return distinctRewrites(query, [split, swapSynonyms(query), swapSynonyms(split)].filter(isString));
};

function isString(value: string | undefined): value is string {
  return typeof value === 'string';
}

export const REWRITE_SYSTEM = [
  'You rewrite search queries for a search over a software test repository.',
  'Give other ways to ask the same question: different words, names spelled out, or the question',
  'split into its parts. Keep each one short. Do not answer the question.',
  'Reply with JSON only: {"queries": ["...", "..."]}.',
].join(' ');

/** What the model may send back. Anything else is ignored and the rules are used instead. */
export const modelRewriteSchema = z.object({
  queries: z.array(z.string().min(1).max(300)).max(10),
});

/**
 * A rewriter that asks the model for other wordings. The model's output is only ever used as
 * search text, never as an instruction; when the model is off, fails or replies with something
 * that is not the expected JSON, the rules give the wordings instead.
 */
export function modelRewriter(
  llm: LlmProvider,
  options: { timeoutMs?: number; max?: number } = {},
): QueryRewriter {
  const max = options.max ?? MAX_REWRITES;
  return async (query) => {
    if (!(await llm.isAvailable())) return rulesRewriter(query);
    try {
      const raw = await llm.complete({
        system: REWRITE_SYSTEM,
        prompt: `Give up to ${max} other ways to ask this.\nQuery: ${query}`,
        json: true,
        ...(options.timeoutMs ? { timeoutMs: options.timeoutMs } : {}),
      });
      const parsed = modelRewriteSchema.safeParse(JSON.parse(raw));
      if (!parsed.success) return rulesRewriter(query);
      // Control characters are dropped so a wording can never break a log line or a terminal.
      const cleaned = parsed.data.queries.map((q) => q.replace(/\p{Cc}/gu, ' '));
      return distinctRewrites(query, cleaned, max);
    } catch {
      // A model that times out or sends broken JSON must not stop the search: rules take over.
      return rulesRewriter(query);
    }
  };
}

/** The rewriter for a mode, or undefined for `none`. */
export function chooseRewriter(
  mode: RewriteMode,
  llm?: LlmProvider,
  options: { timeoutMs?: number } = {},
): QueryRewriter | undefined {
  if (mode === 'none') return undefined;
  if (mode === 'rules' || !llm) return rulesRewriter;
  return modelRewriter(llm, options);
}

export interface MultiQueryOptions extends SearchOptions {
  /** Where the other wordings come from. Without one this is the same as `search`. */
  rewriter?: QueryRewriter;
  /** Reorders the wide candidate list before it is cut to topK. Without one the search order stands. */
  reranker?: Reranker;
}

export interface MultiQueryResult extends SearchResult {
  /** Every wording that was searched, the person's own first. */
  queries: string[];
  /** The reranker's label when it reordered the hits. */
  reranked?: string;
  /** Why the search order was kept, when the reranker failed. */
  rerankError?: string;
}

/**
 * Searches with the query and each of its rewrites, then merges the ranked lists by RRF. A chunk
 * found by several wordings rises. The person's own wording counts like any other in the merge;
 * its mode, note and similarity are the ones reported.
 */
export async function multiQuerySearch(options: MultiQueryOptions): Promise<MultiQueryResult> {
  const { rewriter, reranker, ...base } = options;
  const topK = base.topK ?? 6;
  // Each wording brings more candidates than it keeps, so the merge has something to agree on.
  // Slicing the person's own wide list gives exactly what a plain search with topK would.
  const wide = Math.max(base.candidates ?? 20, topK);
  const first = await search({ ...base, topK: wide });
  const rewrites = rewriter ? await rewriter(options.query) : [];
  const queries = [options.query, ...rewrites];

  let hits = first.hits;
  if (rewrites.length) {
    const results = [
      first,
      ...(await Promise.all(rewrites.map((query) => search({ ...base, query, topK: wide })))),
    ];
    const byId = new Map<string, Hit['chunk']>();
    for (const result of results) for (const hit of result.hits) byId.set(hit.chunk.id, hit.chunk);
    hits = rrf(results.map((r) => r.hits.map((h) => h.chunk.id)))
      .slice(0, wide)
      .map(({ id, score }) => ({ chunk: byId.get(id) as Hit['chunk'], score }));
  }
  // The reranker reads the whole wide list: a passage the search put eleventh can be the answer.
  const reranked = reranker ? await rerankHits(options.query, hits, reranker, topK) : undefined;
  return {
    mode: first.mode,
    ...(first.note ? { note: first.note } : {}),
    // Only the person's own wording sets the similarity: `rag ask` declines below a floor, and a
    // rewrite that happens to sit closer to some chunk must not talk it into answering.
    ...(first.topSimilarity === undefined ? {} : { topSimilarity: first.topSimilarity }),
    hits: reranked ? reranked.hits : hits.slice(0, topK),
    queries,
    ...(reranked?.reranked ? { reranked: reranked.reranked } : {}),
    ...(reranked?.error ? { rerankError: reranked.error } : {}),
  };
}
