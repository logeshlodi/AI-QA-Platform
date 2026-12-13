// A search function for callers that only want passages: the agents' `retrieve` tool (Phase 10 R3)
// and the MCP server. Its shape matches `Retriever` in @aiqa/ai-agents, which this package cannot
// import (ai-agents' judge scores this package's answers), so the two meet by structure.
import fs from 'node:fs';
import { loadEnv, type Env } from '@aiqa/shared';
import { chooseEmbedder, openStore, RAG_INDEX_FILE } from './config';
import type { EmbeddingProvider } from './embed/provider';
import { search } from './search';
import type { VectorStore } from './store/store';
import type { Hit, Trust } from './types';

export interface Passage {
  path: string;
  heading: string;
  line?: number;
  source: string;
  trust: Trust;
  text: string;
  score: number;
}

export type PassageSearch = (
  query: string,
  options?: { topK?: number; sources?: readonly string[] },
) => Promise<Passage[]>;

export function toPassages(hits: readonly Hit[]): Passage[] {
  return hits.map(({ chunk, score }) => ({
    path: chunk.path,
    heading: chunk.heading,
    ...(chunk.line ? { line: chunk.line } : {}),
    source: chunk.source,
    trust: chunk.trust,
    text: chunk.text,
    score,
  }));
}

/** Passages from a store that stays open: tests, and the A/B eval's in-memory index. */
export function storeRetriever(
  store: VectorStore,
  embedder: EmbeddingProvider,
  defaultTopK = 4,
): PassageSearch {
  return async (query, options = {}) => {
    const result = await search({
      store,
      embedder,
      query,
      topK: options.topK ?? defaultTopK,
      ...(options.sources?.length ? { filter: { sources: [...options.sources] } } : {}),
    });
    return toPassages(result.hits);
  };
}

/**
 * The laptop's index as a search, or undefined with the reason when the agents should not use it:
 * RAG_ENABLED is not true (the default, ADR 0004), or there is no index yet. The store is opened for
 * each search and closed again, so a long-running caller never holds the file while it is rebuilt.
 */
export function knowledgeRetriever(
  env: Env = loadEnv(),
  file = RAG_INDEX_FILE,
): { retriever?: PassageSearch; reason: string } {
  if (!env.RAG_ENABLED) return { reason: 'RAG_ENABLED is not true' };
  if (env.RAG_STORE === 'sqlite' && !fs.existsSync(file))
    return { reason: 'there is no knowledge index yet: run pnpm aiqa rag index' };
  if (env.RAG_STORE === 'pgvector' && !env.RAG_DATABASE_URL)
    return { reason: 'RAG_STORE=pgvector needs RAG_DATABASE_URL' };
  let embedder: Promise<EmbeddingProvider> | undefined;
  const retriever: PassageSearch = async (query, options = {}) => {
    embedder ??= chooseEmbedder('auto', env).then((c) => c.embedder);
    const store = openStore(env.RAG_STORE, file, env.RAG_DATABASE_URL);
    try {
      return await storeRetriever(store, await embedder, env.RAG_TOP_K)(query, options);
    } finally {
      await store.close();
    }
  };
  return { retriever, reason: 'the knowledge index' };
}
